#!/usr/bin/perl
# ==============================================================
#  字符影院 · 后台（只用 macOS 自带的 perl）
#  本地 HTTP 服务：给设置窗口提供界面、预览帧、下载/转换/导出任务。
#  用法：perl server.pl <端口文件>
# ==============================================================
use strict;
use warnings;
use IO::Socket::INET;
use IO::Select;
use IO::Compress::Bzip2 qw($Bzip2Error);
use JSON::PP;
use POSIX qw(:sys_wait_h setsid);
use File::Basename qw(dirname basename);
use File::Path qw(make_path remove_tree);
use File::Copy qw(copy);
use Cwd qw(abs_path);
use MIME::Base64 qw(encode_base64);
use Digest::SHA qw(sha256_hex sha1_hex);
use Time::HiRes qw(time sleep);

my $RES  = dirname(abs_path($0));
my $HOME = $ENV{HOME};
my $SUP  = $ENV{ACV_HOME} || "$HOME/Library/Application Support/字符影院";
my $BIN  = "$SUP/bin";
my $LIB  = "$SUP/library";
my $TERM = "$SUP/terminal";
my $JOBF = "$SUP/job.json";
my $WORKS = "$SUP/works";
make_path($BIN, $LIB, $TERM, $WORKS);
$ENV{PATH} = "$BIN:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
my $JSON = JSON::PP->new->canonical;   # 全程按 UTF-8 字节处理，和文件路径一致
my $LUT;
{ open(my $f, '<:raw', "$RES/glyph_table.bin") or die "缺少字符表\n"; local $/; $LUT = <$f>; close $f; }

my %THEMES = (
  phosphor => { name => '荧光绿', fg => [92, 255, 150], bg => [2, 14, 7] },
  amber    => { name => '琥珀',   fg => [255, 178, 70], bg => [20, 9, 0] },
  ice      => { name => '冰川',   fg => [150, 222, 255], bg => [3, 11, 24] },
  sakura   => { name => '樱花',   fg => [255, 160, 205], bg => [22, 5, 15] },
  neon     => { name => '霓虹',   fg => [196, 130, 255], bg => [11, 3, 26] },
  paper    => { name => '纸墨',   fg => [28, 28, 34], bg => [238, 233, 222] },
);

# ---------------------------------------------------------------- 小工具
sub which { my $n = shift; for my $d (split /:/, $ENV{PATH}) { return "$d/$n" if -x "$d/$n" && !-d "$d/$n"; } return undef; }
sub slurp { my $f = shift; open(my $h, '<:raw', $f) or return undef; local $/; my $d = <$h>; close $h; return $d; }
sub spit  { my ($f, $d) = @_; open(my $h, '>:raw', "$f.tmp$$") or return; print $h $d; close $h; rename("$f.tmp$$", $f); }
sub qx_list { my @cmd = @_; my $pid = open(my $h, '-|'); return '' unless defined $pid;
  if (!$pid) { open(STDERR, '>&', \*STDOUT); exec(@cmd) or exit 127; } local $/; my $o = <$h>; close $h; return $o // ''; }
sub run_quiet { my @cmd = @_; my $pid = fork(); return -1 unless defined $pid;
  if (!$pid) { open(STDOUT, '>', '/dev/null'); open(STDERR, '>', '/dev/null'); open(STDIN, '<', '/dev/null'); exec(@cmd) or exit 127; }
  waitpid($pid, 0); return $? >> 8; }
# 只取 osascript 的标准输出（系统有时会往标准错误里打警告，混进来会弄坏文件路径）
sub osa {
  my @lines = @_;
  my $pid = open(my $h, '-|'); return undef unless defined $pid;
  if (!$pid) { open(STDERR, '>', '/dev/null'); exec('/usr/bin/osascript', map { ('-e', $_) } @lines) or exit 127; }
  local $/; my $o = <$h> // ''; close $h;
  $o =~ s/\s+\z//;
  return ($? == 0 && length $o) ? $o : undef;
}
sub asq { my $s = shift; $s =~ s/\\/\\\\/g; $s =~ s/"/\\"/g; return qq("$s"); }
sub shq { my $s = shift; $s =~ s/'/'\\''/g; return "'$s'"; }

# 系统代理（scutil），给 curl / yt-dlp 用
sub system_proxy {
  my $o = qx_list('/usr/sbin/scutil', '--proxy');
  if ($o =~ /HTTPSEnable : 1/) { my ($h) = $o =~ /HTTPSProxy : (\S+)/; my ($p) = $o =~ /HTTPSPort : (\d+)/; return "http://$h:$p" if $h && $p; }
  if ($o =~ /HTTPEnable : 1/)  { my ($h) = $o =~ /HTTPProxy : (\S+)/;  my ($p) = $o =~ /HTTPPort : (\d+)/;  return "http://$h:$p" if $h && $p; }
  if ($o =~ /SOCKSEnable : 1/) { my ($h) = $o =~ /SOCKSProxy : (\S+)/; my ($p) = $o =~ /SOCKSPort : (\d+)/; return "socks5://$h:$p" if $h && $p; }
  return undef;
}

# ---------------------------------------------------------------- 片库
sub item_dir { my $id = shift; $id =~ s/[^a-z0-9]//gi; return "$LIB/$id"; }
sub read_meta { my $d = slurp(item_dir(shift) . '/meta.json'); return $d ? eval { $JSON->decode($d) } : undef; }
sub write_meta { my $m = shift; spit(item_dir($m->{id}) . '/meta.json', $JSON->encode($m)); }
sub library {
  my @out;
  opendir(my $dh, $LIB) or return [];
  for my $d (readdir $dh) { next if $d =~ /^\./; my $m = read_meta($d); push @out, $m if $m && -f $m->{file}; }
  closedir $dh;
  return [sort { $b->{created} <=> $a->{created} } @out];
}
sub new_id { return sprintf('%x%04x', int(time() * 1000), int(rand(65536))); }

sub is_image { return $_[0] =~ /\.(png|jpe?g|webp|bmp|tiff?|heic|heif|avif|jp2|ico|tga|jxl)$/i ? 1 : 0; }
sub probe {
  my $file = shift;
  my $t = qx_list(which('ffmpeg'), '-nostdin', '-hide_banner', '-i', $file);
  my %m = (width => 0, height => 0, duration => 0, hasAudio => ($t =~ /Stream.*Audio:/ ? JSON::PP::true : JSON::PP::false));
  ($m{width}, $m{height}) = ($1 + 0, $2 + 0) if $t =~ /Stream.*Video:.*?\b(\d{2,5})x(\d{2,5})\b/;
  $m{duration} = $1 * 3600 + $2 * 60 + $3 if $t =~ /Duration: (\d+):(\d+):([\d.]+)/;
  $m{vcodec} = $1 if $t =~ /Stream.*Video: (\w+)/;
  $m{probeErr} = (grep { /\S/ } split /\n/, $t)[-1] // '';
  ($m{width}, $m{height}) = ($m{height}, $m{width}) if $t =~ /rotate\s*:\s*-?(90|270)|rotation of -?90/;
  return \%m;
}
# 试着解一帧，确认这个 ffmpeg 能处理该编码
sub decodable {
  my $m = shift;
  my $o = qx_list(which('ffmpeg'), '-nostdin', '-v', 'error', ($m->{image} ? () : ('-ss', '0.5')), '-i', $m->{file}, '-frames:v', '1', '-f', 'null', '-');
  return ($? == 0 && $o !~ /Error|Invalid|not supported|Decoder.*not found/i) ? 1 : 0;
}
sub transcode_h264 {
  my $m = shift;
  my $out = item_dir($m->{id}) . '/video-h264.mp4';
  my $dur = $m->{duration} || 1;
  progress('fetch', 0, '转换为通用格式');
  for my $enc (['h264_videotoolbox', '-b:v', '4M'], ['libx264', '-preset', 'veryfast', '-crf', '22']) {
    my $pid = open(my $h, '-|'); next unless defined $pid;
    if (!$pid) { open(STDERR, '>&', \*STDOUT); exec(which('ffmpeg'), '-nostdin', '-y', '-i', $m->{file}, '-vf', 'scale=-2:min(720\,ih)', '-c:v', @$enc, '-c:a', 'aac', '-b:a', '160k', $out) or exit 127; }
    local $/ = "\r";
    while (my $l = <$h>) { progress('fetch', ($1 * 3600 + $2 * 60 + $3) / $dur, '转换为通用格式') if $l =~ /time=(\d+):(\d+):([\d.]+)/; }
    close $h;
    if ($? == 0 && -s $out) { $m->{original} = $m->{file}; $m->{file} = $out; return 1; }
  }
  return 0;
}
sub finish_item {
  my $m = shift;
  $m->{image} = JSON::PP::true if is_image($m->{file});
  my $p = probe($m->{file}); @$m{keys %$p} = values %$p;
  if ($m->{image}) {
    # 照片：ffmpeg 读不了的格式（如 HEIC）交给系统自带的 sips 转成 jpg
    if (!$m->{width} || !decodable($m)) {
      my $out = item_dir($m->{id}) . '/photo.jpg';
      make_path(dirname($out));
      run_quiet('/usr/bin/sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '95', $m->{file}, '--out', $out);
      die "这张照片的格式读不了\n" unless -s $out;
      $m->{original} = $m->{file}; $m->{file} = $out;
      my $p2 = probe($out); @$m{keys %$p2} = values %$p2;
    }
    $m->{duration} = 0; $m->{hasAudio} = JSON::PP::false;
  }
  die "读不出画面（ffmpeg：" . substr(delete $m->{probeErr} // '', 0, 160) . "）\n" unless $m->{width};
  delete $m->{probeErr};
  if (!$m->{image} && !decodable($m)) {
    my $codec = $m->{vcodec} // '未知';
    transcode_h264($m) or die "这个视频的编码（$codec）当前的 ffmpeg 解不开，也转不了格式\n";
  }
  my $thumb = item_dir($m->{id}) . '/thumb.jpg';
  my $ss = $m->{duration} > 6 ? 2 : $m->{duration} / 3;
  run_quiet(which('ffmpeg'), '-nostdin', '-y', '-loglevel', 'error', ($m->{image} ? () : ('-ss', $ss)), '-i', $m->{file}, '-frames:v', '1', '-vf', 'scale=360:-2', $thumb);
  $m->{thumb} = -s $thumb ? JSON::PP::true : JSON::PP::false;
  write_meta($m);
  return $m;
}

# ---------------------------------------------------------------- 任务（后台子进程）
my $JOB_PID;
sub progress { my ($stage, $pct, $text, %x) = @_; spit($JOBF, $JSON->encode({ state => 'running', stage => $stage, pct => $pct, text => $text, %x })); }
sub start_job {
  my ($name, $fn) = @_;
  return 0 if $JOB_PID && kill(0, $JOB_PID);
  spit($JOBF, $JSON->encode({ state => 'running', stage => $name, pct => 0, text => '准备中' }));
  my $pid = fork();
  return 0 unless defined $pid;
  if ($pid == 0) {
    setsid();
    $SIG{TERM} = sub { kill('TERM', -$$); spit($JOBF, $JSON->encode({ state => 'error', stage => $name, error => '已取消' })); POSIX::_exit(1); };
    my $r = eval { $fn->() };
    if ($@) { my $e = "$@"; $e =~ s/\s+$//; print STDERR scalar(localtime) . " [$name] $e\n"; spit($JOBF, $JSON->encode({ state => 'error', stage => $name, error => $e })); }
    else { spit($JOBF, $JSON->encode({ state => 'done', stage => $name, result => $r })); }
    POSIX::_exit(0);
  }
  $JOB_PID = $pid;
  return 1;
}

sub job_install {
  my $brew = which('brew') or die "请先安装 Homebrew，或自行安装 FFmpeg 和需要的 yt-dlp。\n";
  local $ENV{HOMEBREW_NO_AUTO_UPDATE} = 1;
  local $ENV{HOMEBREW_NO_INSTALL_CLEANUP} = 1;
  for my $tool ('ffmpeg', 'yt-dlp') {
    next if which($tool);
    progress('install', 0, "安装 $tool");
    run_quiet($brew, 'install', $tool) == 0 && which($tool)
      or die "请在终端运行 brew install $tool 完成安装。\n";
  }
  return tools();
}
sub tools { return { ffmpeg => which('ffmpeg') ? JSON::PP::true : JSON::PP::false, ytdlp => which('yt-dlp') ? JSON::PP::true : JSON::PP::false }; }

# ---------------------------------------------------------------- B 站：直接走官方接口（不抓网页，避开 412 风控）
my $UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
my $BAPI = $ENV{ACV_BILI_API} // 'https://api.bilibili.com';
sub bili_curl {
  my ($url, $px, @h) = @_;
  my @a = ('/usr/bin/curl', '-sL', '--compressed', '--connect-timeout', '15', '-m', '40', '-A', $UA,
           '-H', 'Referer: https://www.bilibili.com/', '-H', 'Origin: https://www.bilibili.com', (map { ('-H', $_) } @h),
           '-w', "\n__HTTP__%{http_code}");
  push @a, ($px ? ('-x', $px) : ('--noproxy', '*'));
  my $o = qx_list(@a, $url);
  my ($code) = $o =~ s/\n__HTTP__(\d+)\s*\z//s ? ($1) : (0);
  return ($code + 0, $o);
}
sub bili_json {
  my ($url, $px, @h) = @_;
  my ($code, $body) = bili_curl($url, $px, @h);
  die "B 站拒绝了请求（HTTP 412 风控）\n" if $code == 412;
  die "连不上 B 站（HTTP $code）\n" unless $code == 200;
  my $j = eval { $JSON->decode($body) } or die "B 站返回的数据看不懂\n";
  my $msg = $j->{message} // ''; utf8::encode($msg) if utf8::is_utf8($msg);
  die "B 站返回：$msg（$j->{code}）\n" if ($j->{code} // -1) != 0;
  return $j->{data};
}
sub bili_try {
  my ($url, $dir, $px) = @_;
  if ($url =~ m{b23\.tv}i) {   # 短链接先展开
    my @a = ('/usr/bin/curl', '-sIL', '-o', '/dev/null', '-w', '%{url_effective}', '-A', $UA, ($px ? ('-x', $px) : ('--noproxy', '*')), $url);
    my $u = qx_list(@a); $url = $u if $u =~ m{bilibili\.com};
  }
  my ($bv) = $url =~ /(BV[0-9A-Za-z]{10})/;
  my ($av) = $url =~ m{/av(\d+)}i;
  die "链接里没有找到视频号（BV 号）\n" unless $bv || $av;
  my ($p) = $url =~ /[?&]p=(\d+)/; $p ||= 1;
  my $idq = $bv ? "bvid=$bv" : "aid=$av";
  progress('fetch', 0, '连接 B 站');
  my @ck;
  my $spi = eval { bili_json("$BAPI/x/frontend/finger/spi", $px) };
  push @ck, 'Cookie: buvid3=' . $spi->{b_3} . '; buvid4=' . ($spi->{b_4} // '') . '; b_nut=' . int(time()) if $spi && $spi->{b_3};
  my $v = bili_json("$BAPI/x/web-interface/view?$idq", $px, @ck);
  my $pages = $v->{pages} || [];
  my $cid = ($pages->[$p - 1] || {})->{cid} // $v->{cid} or die "找不到这个视频的分 P\n";
  my $title = $v->{title} // '';
  $title .= " P$p " . ($pages->[$p - 1]{part} // '') if @$pages > 1;
  utf8::encode($title) if utf8::is_utf8($title);      # 统一成 UTF-8 字节，和其它路径一致
  my $pu;
  for my $q ("qn=64&fnval=1&platform=html5&high_quality=1", "qn=32&fnval=0", "qn=16&fnval=1&platform=html5") {
    $pu = eval { bili_json("$BAPI/x/player/playurl?$idq&cid=$cid&$q&fnver=0&fourk=0", $px, @ck) };
    last if $pu && $pu->{durl} && @{ $pu->{durl} };
  }
  die "B 站没有给出视频地址（可能需要登录或是会员视频）\n" unless $pu && $pu->{durl} && @{ $pu->{durl} };
  my @segs = @{ $pu->{durl} };
  my @files;
  for my $i (0 .. $#segs) {
    my $f = "$dir/seg$i." . (($segs[$i]{url} // '') =~ /\.flv/ ? 'flv' : 'mp4');
    my @a = ('/usr/bin/curl', '-#', '-fL', '--retry', '2', '--connect-timeout', '20', '-A', $UA, '-H', 'Referer: https://www.bilibili.com/',
             ($px ? ('-x', $px) : ('--noproxy', '*')), '-o', $f, $segs[$i]{url});
    my $pid = open(my $h, '-|') // die "无法启动下载\n";
    if (!$pid) { open(STDERR, '>&', \*STDOUT); exec(@a) or exit 127; }
    local $/ = "\r";
    while (my $l = <$h>) { progress('fetch', ($i + $1 / 100) / @segs, '下载视频') if $l =~ /([\d.]+)%/; }
    close $h;
    die "视频下载失败\n" if $? != 0 || !-s $f;
    push @files, $f;
  }
  my $out = "$dir/video.mp4";
  if (@files == 1 && $files[0] =~ /\.mp4$/) { rename($files[0], $out); }
  else {
    progress('fetch', 1, '合并视频');
    spit("$dir/list.txt", join('', map { "file '" . basename($_) . "'\n" } @files));
    run_quiet(which('ffmpeg'), '-nostdin', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', "$dir/list.txt", '-c', 'copy', $out);
    unlink @files, "$dir/list.txt";
    die "视频合并失败\n" unless -s $out;
  }
  return { file => $out, title => $title };
}
sub bili_fetch {
  my ($url, $dir, $proxy) = @_;
  my $err = '';
  for my $px (undef, ($proxy ? ($proxy) : ())) {   # 先直连（国内网站走代理反而容易被拦），不行再走系统代理
    my $r = eval { bili_try($url, $dir, $px) };
    return $r if $r;
    $err = $@; print STDERR scalar(localtime) . " [bili] " . ($px ? "代理 $px" : '直连') . "：$err";
  }
  die $err;
}

sub job_fetch {
  my $url = shift;
  for my $m (@{ library() }) {
    next unless ($m->{source} // '') eq $url;
    return $m if decodable($m);
    remove_tree(item_dir($m->{id}));          # 旧文件解不出画面，删掉重下
  }
  my $m = { id => new_id(), title => '', source => $url, created => int(time() * 1000), kind => 'url' };
  my $dir = item_dir($m->{id}); make_path($dir);
  my $proxy = system_proxy();
  my $bili = $url =~ m{bilibili\.com|b23\.tv}i ? 1 : 0;
  my $bili_err = '';
  if ($bili) {
    my $r = eval { bili_fetch($url, $dir, $proxy) };
    if ($r) {
      $m->{file} = $r->{file}; $m->{title} = $r->{title} || '未命名视频';
      progress('fetch', 1, '分析视频');
      return finish_item($m);
    }
    $bili_err = $@; $bili_err =~ s/\s+$//;
    progress('fetch', 0, '改用 yt-dlp 下载');
  }
  my @base = ('--ignore-config', '--newline', '--no-playlist', '--ffmpeg-location', which('ffmpeg'),
    '-f', 'bv*[height<=720][vcodec^=avc]+ba/bv*[height<=720]+ba/b[height<=720]/bv*+ba/b', '-S', 'vcodec:h264,res:720,acodec:m4a',
    '--merge-output-format', 'mp4', '-o', "$dir/video.%(ext)s", '--print-to-file', '%(title)s', "$dir/title.txt");
  push @base, ('--user-agent', $UA, '--add-header', 'Referer:https://www.bilibili.com/') if $bili;
  # 代理设置：B 站先直连再走代理；其他网站先走系统代理
  my @pxs = $bili ? ([ '--proxy', '' ], ($proxy ? ([ '--proxy', $proxy ]) : ())) : ([ $proxy ? ('--proxy', $proxy) : () ]);
  my $try = sub {
    my @extra = @_; my $part = 0;
    my $pid = open(my $h, '-|');
    if (!$pid) { open(STDERR, '>&', \*STDOUT); exec(which('yt-dlp'), @extra, @base, $url) or exit 127; }
    my $err = '';
    while (my $l = <$h>) {
      $part++ if $l =~ /Destination:/;
      if ($l =~ /\[download\]\s+([\d.]+)%/) { progress('fetch', $1 / 100, $part > 1 ? '下载音频' : '下载视频'); }
      elsif ($l =~ /\[Merger\]/) { progress('fetch', 1, '合并音视频'); }
      $err = $l if $l =~ /ERROR/;
    }
    close $h; return ($? == 0, $err);
  };
  progress('fetch', 0, '连接中');
  my ($ok, $err) = (0, '');
  for my $px (@pxs) { ($ok, $err) = $try->(@$px); last if $ok; }
  if (!$ok && $bili) {
    $err = ($err =~ /412/ || $bili_err =~ /412/)
      ? "该链接暂不可用。请拖入你有权使用的本地视频。"
      : ($bili_err || $err);
  }
  opendir(my $dh, $dir); my ($v) = grep { /^video\.(mp4|mkv|webm|mov|flv)$/ } readdir $dh; closedir $dh;
  if (!$ok || !$v) { remove_tree($dir); $err =~ s/^.*?ERROR:\s*//; die '下载失败' . ($err ? '：' . substr($err, 0, 400) : '') . "\n"; }
  $m->{file} = "$dir/$v";
  my $t = slurp("$dir/title.txt") // ''; ($t) = split /\n/, $t; $m->{title} = $t || '未命名视频';
  progress('fetch', 1, '分析视频');
  return finish_item($m);
}

sub import_file {
  my ($file, $title) = @_;
  for my $m (@{ library() }) { return $m if ($m->{source} // '') eq $file; }
  my $m = { id => new_id(), title => $title // basename($file) =~ s/\.[^.]+$//r, source => $file, file => $file,
            created => int(time() * 1000), kind => 'file' };
  make_path(item_dir($m->{id}));
  return finish_item($m);
}

sub job_pick {
  my $p = osa('activate', 'POSIX path of (choose file with prompt "选择视频或照片" of type {"public.movie", "public.image", "public.mpeg-4", "com.apple.quicktime-movie", "mkv", "flv", "webm", "avi", "wmv", "ts", "m2ts", "ogv", "3gp", "rmvb", "gif", "heic"})');
  die "已取消\n" unless defined $p && length $p;
  progress('import', 0.5, '分析文件');
  return import_file($p);
}

# ---------------------------------------------------------------- 像素 → 字符格（与界面预览同一套公式）
my @LV = (0, 95, 135, 175, 215, 255);
sub q256 {
  my ($r, $g, $b) = @_;
  my @c = map { $_ < 48 ? 0 : $_ < 115 ? 1 : (($_ - 35) / 40 > 5 ? 5 : int(($_ - 35) / 40)) } ($r, $g, $b);
  my $dc = ($LV[$c[0]] - $r) ** 2 + ($LV[$c[1]] - $g) ** 2 + ($LV[$c[2]] - $b) ** 2;
  my $avg = ($r + $g + $b) / 3;
  my $gi = $avg > 238 ? 23 : ($avg < 8 ? 0 : int(($avg - 8) / 10 + 0.5));
  my $gv = 8 + 10 * $gi;
  my $dg = ($gv - $r) ** 2 + ($gv - $g) ** 2 + ($gv - $b) ** 2;
  return $dg < $dc ? 232 + $gi : 16 + 36 * $c[0] + 6 * $c[1] + $c[2];
}
sub norm_settings {
  my $s = shift || {};
  my %o = (cols => 160, mode => 'ascii', color => 'color', theme => 'phosphor', brightness => 0, contrast => 1, gamma => 1, invert => 0, fps => 24, th => 5, %$s);
  $o{th} = 5 unless ($o{th} // '') =~ /^\d+(\.\d+)?$/; $o{th} = 40 if $o{th} > 40;
  $o{fps} = int($o{fps}); $o{fps} = 24 unless $o{fps} >= 8 && $o{fps} <= 30;
  $o{cols} = int($o{cols}); $o{cols} = 40 if $o{cols} < 40; $o{cols} = 480 if $o{cols} > 480;
  $o{theme} = 'phosphor' unless $THEMES{$o{theme}};
  $o{invert} = $o{invert} ? 1 : 0;
  return \%o;
}
sub frame_kind { my $s = shift; return 'F' if $s->{mode} eq 'full'; return $s->{color} eq 'color' ? 'C' : 'A'; }

sub needs_rgb { my $s = shift; return (frame_kind($s) eq 'C' || ($s->{mode} eq 'full' && $s->{color} eq 'color')) ? 1 : 0; }

# 不需要颜色的画面（黑白 / 主题色）：让 ffmpeg 直接给灰度，数据量只有彩色的 1/3
sub make_gray_converter {
  my $s = shift;
  my $kind = frame_kind($s);
  my $th = $THEMES{$s->{theme}};
  my (@map, $ident);
  $ident = 1;
  for my $v (0 .. 255) {
    my $x = ($v / 255 - 0.5) * $s->{contrast} + 0.5 + $s->{brightness};
    $x = 0 if $x < 0; $x = 1 if $x > 1; $x = $x ** $s->{gamma}; $x = 1 - $x if $s->{invert};
    $map[$v] = int($x * 255 + 0.5); $ident = 0 if $map[$v] != $v;
  }
  my $tr = $ident ? undef : eval('sub { $_[0] =~ tr/\x00-\xff/' . join('', map { sprintf '\\x%02x', $_ } @map) . '/ }');
  my @lut = unpack('C*', $LUT);
  my @gray = map { q256($_, $_, $_) } 0 .. 255;
  my @tint = map { my $l = $_ / 255; q256(map { $th->{bg}[$_] + ($th->{fg}[$_] - $th->{bg}[$_]) * $l } 0 .. 2) } 0 .. 255;
  my $pal = $s->{color} eq 'theme' ? \@tint : \@gray;
  my $isF = $kind eq 'F';
  my $TH = $s->{th};
  my (@PT, @PB, @OC, @O2);
  return sub {
    my ($buf, $cols, $rows) = @_;
    $tr->($buf) if $tr;
    my @p = unpack('C*', $buf);
    my (@ch, @c2);
    my $i = -1;
    for my $r (0 .. $rows - 1) {
      my $o = 2 * $r * $cols;
      for my $c (0 .. $cols - 1) {
        my ($lt, $lb) = ($p[$o + $c], $p[$o + $cols + $c]);
        $i++;
        if (defined $PT[$i] && abs($lt - $PT[$i]) + abs($lb - $PB[$i]) < $TH) {
          push @ch, $OC[$i]; push @c2, $O2[$i] if $isF;
          next;
        }
        $PT[$i] = $lt; $PB[$i] = $lb;
        if ($isF) { push @ch, ($OC[$i] = $pal->[$lt]); push @c2, ($O2[$i] = $pal->[$lb]); }
        else      { push @ch, ($OC[$i] = $lut[($lt << 8) | $lb]); }
      }
    }
    return pack('C*', @ch, @c2);
  };
}

sub make_converter {
  my $s = shift;
  return make_gray_converter($s) unless needs_rgb($s);
  my (@adj, @LR, @LG, @LB);
  for my $v (0 .. 255) {
    my $x = ($v / 255 - 0.5) * $s->{contrast} + 0.5 + $s->{brightness};
    $x = 0 if $x < 0; $x = 1 if $x > 1; $x = $x ** $s->{gamma}; $x = 1 - $x if $s->{invert};
    $adj[$v] = $x; $LR[$v] = 0.2126 * $x * 255; $LG[$v] = 0.7152 * $x * 255; $LB[$v] = 0.0722 * $x * 255;
  }
  my @a255 = map { $_ * 255 } @adj;
  my @lut = unpack('C*', $LUT);
  my $kind = frame_kind($s);
  my %qc;
  my $q = sub { my ($r, $g, $b) = map { int($_) } @_; my $k = (($r >> 2) << 12) | (($g >> 2) << 6) | ($b >> 2); $qc{$k} //= q256($r, $g, $b); };
  my (@PT, @PB, @OC, @O2);     # 上一帧每格的亮度和输出
  my $TH = $s->{th};           # 亮度变化小于这个值（0-255）就沿用上一帧
  return sub {
    my ($buf, $cols, $rows) = @_;
    my @p = unpack('C*', $buf);
    my (@ch, @c2);
    my $w3 = $cols * 3;
    my $i = -1;
    for my $r (0 .. $rows - 1) {
      my $top = 2 * $r * $w3; my $bot = $top + $w3;
      for (my $c = 0; $c < $w3; $c += 3) {
        my ($a, $b) = ($top + $c, $bot + $c);
        my $lt = $LR[$p[$a]] + $LG[$p[$a + 1]] + $LB[$p[$a + 2]];
        my $lb = $LR[$p[$b]] + $LG[$p[$b + 1]] + $LB[$p[$b + 2]];
        $i++;
        if (defined $PT[$i] && abs($lt - $PT[$i]) + abs($lb - $PB[$i]) < $TH) {
          push @ch, $OC[$i]; push @c2, $O2[$i];
          next;
        }
        $PT[$i] = $lt; $PB[$i] = $lb;
        if ($kind eq 'F') {
          push @ch, ($OC[$i] = $q->($a255[$p[$a]], $a255[$p[$a + 1]], $a255[$p[$a + 2]]));
          push @c2, ($O2[$i] = $q->($a255[$p[$b]], $a255[$p[$b + 1]], $a255[$p[$b + 2]]));
        } else {
          push @ch, ($OC[$i] = $lut[(int($lt + 0.5) << 8) | int($lb + 0.5)]);
          my $rr = $adj[$p[$a]] + $adj[$p[$b]]; my $gg = $adj[$p[$a + 1]] + $adj[$p[$b + 1]]; my $bb = $adj[$p[$a + 2]] + $adj[$p[$b + 2]];
          my $m = $rr > $gg ? $rr : $gg; $m = $bb if $bb > $m; $m = 1e-4 if $m < 1e-4;
          push @c2, ($O2[$i] = $q->($rr / $m * 255, $gg / $m * 255, $bb / $m * 255));
        }
      }
    }
    return pack('C*', @ch, @c2);
  };
}

sub ncpu {
  for my $c (['/usr/sbin/sysctl', '-n', 'hw.ncpu'], ['/usr/bin/nproc']) {
    my $n = qx_list(@$c); $n =~ s/\D//g; return $n + 0 if length $n && $n > 0;
  }
  return 2;
}

# 一段画面交给一个子进程转换；每段自己压缩成 bzip2 流，最后直接首尾拼接
sub convert_segment {
  my ($o, $k, $start, $cnt) = @_;
  my $pid = fork(); die "无法创建转换进程\n" unless defined $pid;
  return $pid if $pid;
  $SIG{TERM} = 'DEFAULT';
  my $code = 3;
  eval {
    my $conv = make_converter($o->{s});
    my $gz = IO::Compress::Bzip2->new("$o->{dir}/seg.$k.bz2", BlockSize100K => 9) or die "$Bzip2Error\n";
    my @a = ($o->{ff}, '-nostdin', '-loglevel', 'error');
    push @a, ('-ss', sprintf('%.4f', $start)) if $start > 0;
    push @a, ('-i', $o->{file}, '-an', '-vf', $o->{vf});
    push @a, ('-frames:v', $cnt) if $cnt;
    push @a, ('-f', 'rawvideo', '-');
    my $cp = open(my $h, '-|') // die "无法启动 ffmpeg\n";
    if (!$cp) { open(STDERR, '>', "$o->{dir}/seg.$k.err"); exec(@a) or POSIX::_exit(127); }
    binmode $h;
    my ($n, $buf, $prev) = (0, '');
    my $fb = $o->{fb};
    while (1) {
      my $got = read($h, $buf, $fb - length($buf), length($buf));
      last unless $got;
      next if length($buf) < $fb;
      my $rec = $conv->($buf, $o->{cols}, $o->{rows});
      print $gz (defined $prev ? "\0" . ($rec ^ $prev) : "\1" . $rec);   # 1 字节标记 + 与上一帧的差
      $prev = $rec; $buf = ''; $n++;
      spit("$o->{dir}/seg.$k.n", $n) if $n % 12 == 0;
    }
    close $h; $gz->close;
    spit("$o->{dir}/seg.$k.n", $n);
    $code = $n ? 0 : 3;
  };
  print STDERR "[seg $k] $@" if $@;
  POSIX::_exit($code);
}

sub grid_for { my ($m, $cols) = @_; my $pxh = int($cols * $m->{height} / $m->{width} / 2 + 0.5) * 2; $pxh = 2 if $pxh < 2; return ($cols, $pxh / 2, $pxh); }

# 确保条目的视频文件存在且能解码；不行就用原文件、重新下载或转码
sub ensure_media {
  my $m = shift;
  if (!-f ($m->{file} // '')) {
    print STDERR scalar(localtime) . " [media] 文件不存在：" . ($m->{file} // '(空)') . "\n";
    if ($m->{original} && -f $m->{original}) { $m->{file} = $m->{original}; delete $m->{original}; }
    elsif (($m->{kind} // '') eq 'url') {
      progress('build', 0, '视频文件不见了，重新下载');
      my $src = $m->{source};
      remove_tree(item_dir($m->{id}));
      my $n = job_fetch($src);
      return $n;                                  # 新条目（新 id）
    }
    else { die "找不到视频文件：$m->{file}（可能被移动或删除了），请重新导入\n"; }
  }
  if (!$m->{image} && !decodable($m)) {
    print STDERR scalar(localtime) . " [media] 解码失败，转码：$m->{file}\n";
    transcode_h264($m) or die "这个视频的编码（" . ($m->{vcodec} // '未知') . "）解不开，也转不了格式\n";
  }
  write_meta($m);
  return $m;
}

sub build_terminal {
  my ($id, $s0, $a0) = @_;
  my $m = read_meta($id) or die "找不到这个视频（可能已从片库删除），请重新导入\n";
  $m = ensure_media($m);
  $id = $m->{id};
  my $s = norm_settings($s0);
  my %a = (source => 'original', file => '', volume => 1, offsetMs => 0, abr => 80, mono => 0, %{ $a0 || {} });
  $a{source} = 'none' if $m->{image};
  my $key = substr(sha1_hex($JSON->encode(['v4', $m->{file}, $s, $a{source}, $a{file}, $a{offsetMs} + 0, $a{abr} + 0, $a{mono} ? 1 : 0])), 0, 16);
  my $dir = "$TERM/$key";
  my ($cols, $rows, $pxh) = grid_for($m, $s->{cols});
  my $vol = $a{volume} + 0; $vol = 0 if $vol < 0; $vol = 2 if $vol > 2;
  (my $title = $m->{title}) =~ s/\n/ /g;
  my $conf = "title=$title\nvolume=" . sprintf('%.2f', $vol) . "\n" . ($m->{image} ? "still=1\n" : '') . 'secs=' . sprintf('%.2f', $m->{duration} || 0) . "\n";
  my $res = { dir => $dir, key => $key, cols => $cols, rows => $rows, title => $m->{title}, settings => $s, item => $m,
              audio => { source => $a{source}, file => $a{file}, offsetMs => $a{offsetMs} + 0, volume => $vol } };
  if (-f "$dir/.done") { spit("$dir/play.conf", $conf); copy("$RES/play.pl", "$dir/play.pl"); return $res; }
  remove_tree($dir); make_path($dir);
  my $ff = which('ffmpeg');

  progress('build', 0, '处理声音');
  my $off = int($a{offsetMs} || 0);
  my $src = ($a{source} eq 'custom' && $a{file} && -f $a{file}) ? $a{file} : ($a{source} eq 'original' && $m->{hasAudio}) ? $m->{file} : undef;
  if ($src) {
    my @args = ('-nostdin', '-y', '-loglevel', 'error');
    push @args, ('-ss', -$off / 1000) if $off < 0;
    push @args, ('-i', $src, '-vn', '-t', ($m->{duration} || 36000), '-ac', ($a{mono} ? '1' : '2'), '-ar', ($a{abr} < 64 ? '32000' : '44100'));
    push @args, ('-af', "adelay=$off|$off") if $off > 0;
    push @args, ('-c:a', 'aac', '-b:a', int($a{abr}) . 'k', "$dir/audio.m4a");
    unlink "$dir/audio.m4a" if run_quiet($ff, @args) != 0;
  }

  my $kind = frame_kind($s);
  my ($fg, $bg) = (-1, -1);
  if ($s->{mode} eq 'ascii' && $s->{color} eq 'theme') { $fg = q256(@{ $THEMES{$s->{theme}}{fg} }); $bg = q256(@{ $THEMES{$s->{theme}}{bg} }); }
  my $img = $m->{image} ? 1 : 0;
  my $fps = $img ? 1 : $s->{fps};
  my $us = $img ? 1000000 : int(1e6 / $fps + 0.5);
  my $total = $img ? 1 : (int(($m->{duration} || 0) * $fps) || 0);
  my $rgb = needs_rgb($s);
  my $o = { s => $s, ff => $ff, file => $m->{file}, dir => $dir, cols => $cols, rows => $rows,
            fb => $cols * $pxh * ($rgb ? 3 : 1),
            vf => ($img ? '' : "fps=$fps,") . "scale=$cols:$pxh:flags=area,format=" . ($rgb ? 'rgb24' : 'gray') };
  # 分段并行：每个 CPU 核心转换一段
  my $nw = 1;
  if (!$img && $total >= 300) { $nw = int($total / 150); my $c = ncpu(); $nw = $c if $nw > $c; $nw = 6 if $nw > 6; $nw = 1 if $nw < 1; }
  my $per = $nw > 1 ? int(($total + $nw - 1) / $nw) : 0;
  my @pids;
  progress('build', 0, $nw > 1 ? "生成终端画面（$nw 路并行）" : '生成终端画面');
  for my $k (0 .. $nw - 1) {
    push @pids, convert_segment($o, $k, $per ? $k * $per / $fps : 0, $img ? 1 : ($k < $nw - 1 ? $per : 0));
  }
  my %st; my $left = @pids;
  while ($left) {
    for my $k (0 .. $#pids) {
      next if exists $st{$k};
      my $w = waitpid($pids[$k], WNOHANG);
      if ($w > 0) { $st{$k} = $? >> 8; $left--; }
    }
    last unless $left;
    my $done = 0; for my $k (0 .. $#pids) { my $v = slurp("$dir/seg.$k.n"); $done += $v if defined $v && $v =~ /^\d+$/; }
    progress('build', ($total && $done / $total < 1) ? $done / $total : ($total ? 1 : 0), "生成终端画面 $done" . ($total ? " / $total" : '') . " 帧");
    sleep(0.25);
  }
  my ($n, @segs) = (0);
  for my $k (0 .. $#pids) {
    my $v = slurp("$dir/seg.$k.n"); $v = (defined $v && $v =~ /^\d+$/) ? $v + 0 : 0;
    if ($st{$k} == 0 && $v > 0) { $n += $v; push @segs, "$dir/seg.$k.bz2"; }
  }
  if (!$n) {
    my $e = slurp("$dir/seg.0.err") // ''; my @l = grep { /\S/ } split /\n/, $e;
    print STDERR scalar(localtime) . " [build] ffmpeg 输入：$m->{file}\n$e\n";
    remove_tree($dir);
    die "生成终端画面失败" . (@l ? "：" . substr($l[-1], 0, 160) : '（ffmpeg 没有输出画面）') . "\n";
  }
  # 头部单独一个 bzip2 流，后面直接接各段的流（播放器按多流读取）
  my $gz = IO::Compress::Bzip2->new("$dir/frames.bz2", BlockSize100K => 1) or die "无法写入：$Bzip2Error\n";
  print $gz "ACV4 $cols $rows $us $kind $fg $bg\n";
  $gz->close;
  open(my $out, '>>:raw', "$dir/frames.bz2") or die "无法写入\n";
  for my $f (@segs) { open(my $in, '<:raw', $f) or next; local $/ = \1048576; print $out $_ while <$in>; close $in; }
  close $out;
  unlink glob("$dir/seg.*");
  copy("$RES/play.pl", "$dir/play.pl");
  spit("$dir/play.conf", $conf);
  spit("$dir/.done", $n);
  return $res;
}

sub job_play {
  my ($id, $s, $a) = @_;
  my $b = build_terminal($id, $s, $a);
  my $cmd = "$b->{dir}/在终端播放.command";
  spit($cmd, "#!/bin/bash\nprintf '\\033]0;%s\\007' " . shq($b->{title}) . "\nexec /usr/bin/perl " . shq("$b->{dir}/play.pl") . "\n");
  chmod 0755, $cmd;
  run_quiet('/usr/bin/open', '-a', 'Terminal', $cmd);
  return { cols => $b->{cols}, rows => $b->{rows}, item => $b->{item} };
}

sub style_name { my $s = shift; return ($s->{mode} eq 'full' ? '满字符' : '字符') . ' · ' .
  ($s->{color} eq 'mono' ? '黑白' : $s->{color} eq 'color' ? '彩色' : $THEMES{$s->{theme}}{name}); }

# 打包成单文件：文本头 + 直接拼接的二进制 tar（不做 base64，省 25%）
sub package_standalone {
  my ($m, $b, $out) = @_;
  my @files = ('play.pl', 'play.conf', 'frames.bz2', (-f "$b->{dir}/audio.m4a" ? 'audio.m4a' : ()));
  my $tar = "$SUP/export-$$.tar";
  local $ENV{COPYFILE_DISABLE} = 1;
  run_quiet('/usr/bin/tar', '-b', '1', '-cf', $tar, '-C', $b->{dir}, @files) == 0 or die "打包失败\n";
  my $payload = slurp($tar); unlink $tar;
  my $sha = sha256_hex($payload);
  my $head = slurp("$RES/header.sh");
  (my $t = $m->{title}) =~ s/\n/ /g;
  my %r = (TITLE => $t, COLS => $b->{cols}, ROWS => $b->{rows}, STYLE => style_name($b->{settings}), FPS => $b->{settings}{fps},
           SECS => int($m->{duration} + 0.5), SHA16 => substr($sha, 0, 16), SHA => $sha, SIZE => length($payload), OFFSET => '0' x 10);
  $head =~ s/__(TITLE|COLS|ROWS|STYLE|FPS|SECS|SHA16|SHA|SIZE)__/$r{$1}/g;
  my $off = sprintf('%010d', length($head));       # 头部长度固定，替换后不变
  $head =~ s/__OFFSET__/$off/;
  spit($out, $head . $payload);
  chmod 0755, $out;
  return -s $out;
}

# 打包成「双击即看」的单文件：一个 .html
#  · 双击：浏览器播放（不用执行权限，不会被 macOS 安全检查拦，Windows 也能看）
#  · bash 这个文件：在终端里播放（文件开头是一段 shell，数据和网页共用）
sub html_esc { my $s = shift; $s =~ s/&/&amp;/g; $s =~ s/</&lt;/g; $s =~ s/>/&gt;/g; $s =~ s/"/&quot;/g; return $s; }
sub package_share {
  my ($m, $b, $out) = @_;
  my $d = $b->{dir};
  my @parts = (['play.conf', slurp("$d/play.conf") // ''], ['play.pl', slurp("$d/play.pl") // slurp("$RES/play.pl")], ['frames.bz2', slurp("$d/frames.bz2")]);
  push @parts, ['audio.m4a', slurp("$d/audio.m4a")] if -s "$d/audio.m4a";
  my $data = join('', map { qq(<script type="text/plain" data-file="$_->[0]">\n) . encode_base64($_->[1]) . "</script>\n" } @parts);
  my $sha = sha256_hex($data);
  my $t = $m->{title}; $t =~ s/[\r\n]+/ /g;
  (my $st = $t) =~ s/-->/—>/g;
  my $tpl = slurp("$RES/share.html") or die "缺少导出模板\n";
  $tpl =~ s/__STITLE__/$st/g; $tpl =~ s/__SHA16__/substr($sha, 0, 16)/ge;
  my $et = html_esc($t); $tpl =~ s/__TITLE__/$et/g;
  $tpl =~ s/<!--DATA-->/$data/;
  spit($out, $tpl);
  chmod 0755, $out;
  return -s $out;
}

# ---------------------------------------------------------------- 作品：分析好的结果（链接 + 设置 + 字符画面），可以反复播放 / 导出
sub work_dir { my $w = shift // ''; $w =~ s/[^a-z0-9]//gi; return "$WORKS/$w"; }
sub read_work { my $d = slurp(work_dir(shift) . '/work.json'); return $d ? eval { $JSON->decode($d) } : undef; }
sub works {
  my @out;
  opendir(my $dh, $WORKS) or return [];
  for my $d (readdir $dh) {
    next if $d =~ /^\./;
    my $w = read_work($d) or next;
    $w->{ready} = -f "$w->{dir}/.done" ? JSON::PP::true : JSON::PP::false;
    my $m = read_meta($w->{item} // '');
    $w->{hasVideo} = ($m && -f ($m->{file} // '')) ? JSON::PP::true : JSON::PP::false;
    push @out, $w;
  }
  closedir $dh;
  return [sort { ($b->{updated} // 0) <=> ($a->{updated} // 0) } @out];
}
sub save_work {
  my ($b) = @_;
  my $m = $b->{item};
  my $wid = $b->{key};
  my $wd = work_dir($wid); make_path($wd);
  my $old = read_work($wid) || {};
  my $size = 0; $size += (-s "$b->{dir}/$_" // 0) for qw(frames.bz2 audio.m4a);
  my $w = { wid => $wid, item => $m->{id}, title => $m->{title}, source => $m->{source}, kind => $m->{kind}, image => $m->{image} ? JSON::PP::true : JSON::PP::false,
            width => $m->{width}, height => $m->{height}, duration => $m->{duration} + 0,
            settings => $b->{settings}, audio => $b->{audio}, dir => $b->{dir}, cols => $b->{cols}, rows => $b->{rows},
            frames => (slurp("$b->{dir}/.done") // 0) + 0, size => $size, style => style_name($b->{settings}),
            created => $old->{created} // int(time() * 1000), updated => int(time() * 1000) };
  copy(item_dir($m->{id}) . '/thumb.jpg', "$wd/thumb.jpg") if -f item_dir($m->{id}) . '/thumb.jpg';
  spit("$wd/work.json", $JSON->encode($w));
  $w->{ready} = JSON::PP::true; $w->{hasVideo} = JSON::PP::true;
  return $w;
}
sub job_analyze {
  my ($id, $s, $a) = @_;
  my $b = build_terminal($id, $s, $a);
  progress('build', 1, '储存');
  return save_work($b);
}
# 作品的字符画面还在就直接用；被清掉了而视频还在，就按原设置重新分析
sub work_build {
  my ($w) = @_;
  return { dir => $w->{dir}, cols => $w->{cols}, rows => $w->{rows}, title => $w->{title}, settings => $w->{settings} } if -f "$w->{dir}/.done";
  my $m = read_meta($w->{item} // '');
  die "这个作品的数据和原视频都不在了，请重新输入链接分析\n" unless $m;
  my $b = build_terminal($m->{id}, $w->{settings}, $w->{audio});
  save_work($b);
  return $b;
}
sub job_play_work {
  my ($wid, $vol) = @_;
  my $w = read_work($wid) or die "找不到这个作品\n";
  my $b = work_build($w);
  my $v = defined $vol ? $vol + 0 : ($w->{audio}{volume} // 1); $v = 0 if $v < 0; $v = 2 if $v > 2;
  (my $title = $w->{title}) =~ s/\n/ /g;
  spit("$b->{dir}/play.conf", "title=$title\nvolume=" . sprintf('%.2f', $v) . "\n" . ($w->{image} ? "still=1\n" : '') . 'secs=' . sprintf('%.2f', $w->{duration} || 0) . "\n");
  copy("$RES/play.pl", "$b->{dir}/play.pl");
  my $cmd = "$b->{dir}/在终端播放.command";
  spit($cmd, "#!/bin/bash\nprintf '\\033]0;%s\\007' " . shq($w->{title}) . "\nexec /usr/bin/perl " . shq("$b->{dir}/play.pl") . "\n");
  chmod 0755, $cmd;
  run_quiet('/usr/bin/open', '-a', 'Terminal', $cmd);
  return { cols => $b->{cols}, rows => $b->{rows} };
}
sub job_export_work {
  my ($wid) = @_;
  my $w = read_work($wid) or die "找不到这个作品\n";
  my $m = read_meta($w->{item} // '');
  return job_export($m->{id}, $w->{settings}, $w->{audio}) if $m && -f ($m->{file} // '');
  # 原视频不在了：直接打包已存的字符画面
  my $b = work_build($w);
  my $out = export_path($w->{title});
  my $size = package_share({ title => $w->{title} }, $b, $out);
  return { file => $out, size => $size, orig => 0, note => '', smaller => JSON::PP::false };
}

sub export_path {
  my $t = shift // '';
  (my $safe = $t) =~ s{[/:\\\n\r\t]}{_}g; $safe =~ s/^[ ._]+//; $safe = substr($safe, 0, 80) || '字符视频';
  my $SUFFIX = '——终端影院';
  my $out = $ENV{ACV_EXPORT_TO} // osa('activate', 'POSIX path of (choose file name with prompt "导出独立播放文件" default name ' . asq("$safe$SUFFIX.html") . ' default location (path to downloads folder))');
  die "已取消\n" unless defined $out && length $out;
  $out =~ s/\.(command|html?)$//i;
  $out .= $SUFFIX unless $out =~ /\Q$SUFFIX\E$/;
  return "$out.html";
}
sub job_export {
  my ($id, $s0, $a) = @_;
  my $m = read_meta($id) or die "找不到这个视频\n";
  my $out = export_path($m->{title});

  # 目标：比原视频小。超过就依次降帧率、降分辨率重新生成
  my $orig = -s ($m->{original} // $m->{file}) || 0;
  my $s = norm_settings($s0);
  # 每一档 = [画面改动, 音频改动, 说明]；先轻后重，直到比原文件小
  my @plan = ([{}, {}, '']);
  unless ($m->{image}) {
    push @plan, [{ th => 12 }, { abr => 64 }, '合并相近画面、音频码率降到 64k'];
    my $f15 = $s->{fps} > 15 ? 15 : $s->{fps};
    push @plan, [{ th => 14, fps => $f15 }, { abr => 48, mono => 1 }, "帧率 $f15、音频改单声道 48k"];
    for my $k (0.8, 0.65, 0.5, 0.4) {
      my $c = int($s->{cols} * $k / 2) * 2; next if $c < 60;
      push @plan, [{ th => 14, fps => $f15, cols => $c }, { abr => 48, mono => 1 }, "帧率 $f15、分辨率降到 $c 列、音频单声道"];
    }
  } else {
    for my $k (0.7, 0.5) { my $c = int($s->{cols} * $k / 2) * 2; push @plan, [{ cols => $c }, {}, "分辨率降到 $c 列"] if $c >= 60; }
  }
  my ($size, $note) = (0, '');
  for my $i (0 .. $#plan) {
    my ($chg, $ach, $why) = @{ $plan[$i] };
    my $ss = { %$s, %$chg };
    my $aa = { %{ $a || {} }, %$ach };
    progress('export', 0, $i ? "文件比原文件大，自动调整：$why" : '生成画面');
    my $b = build_terminal($id, $ss, $aa);
    progress('export', 0.98, '打包');
    $size = package_share($m, $b, $out);
    $note = $why;
    last if !$orig || $size < $orig;
  }
  return { file => $out, size => $size, orig => $orig, note => $note, smaller => ($orig && $size < $orig) ? JSON::PP::true : JSON::PP::false };
}

# ---------------------------------------------------------------- HTTP
open my $random, '<:raw', '/dev/urandom' or die 'No system randomness';
read($random, my $bytes, 24) == 24 or die 'No system randomness';
close $random;
my $TOKEN = unpack('H*', $bytes);
my %MIME = (html => 'text/html; charset=utf-8', js => 'text/javascript; charset=utf-8', css => 'text/css; charset=utf-8',
  png => 'image/png', jpg => 'image/jpeg', svg => 'image/svg+xml', bin => 'application/octet-stream',
  mp4 => 'video/mp4', m4a => 'audio/mp4', mp3 => 'audio/mpeg', wav => 'audio/wav', aac => 'audio/aac', mov => 'video/quicktime',
  mkv => 'video/x-matroska', webm => 'video/webm', flac => 'audio/flac', ogg => 'audio/ogg', aiff => 'audio/aiff');
my %ALLOW_AUDIO;

sub respond {
  my ($c, $code, $type, $body, %h) = @_;
  my %txt = (200 => 'OK', 206 => 'Partial Content', 400 => 'Bad Request', 403 => 'Forbidden', 404 => 'Not Found', 416 => 'Range Not Satisfiable', 500 => 'Error');
  my $hdr = "HTTP/1.1 $code " . ($txt{$code} // 'OK') . "\r\nContent-Type: $type\r\nContent-Length: " . length($body) .
            "\r\nCache-Control: no-store\r\nConnection: close\r\n";
  $hdr .= "$_: $h{$_}\r\n" for keys %h;
  print $c $hdr, "\r\n", $body;
}
sub json_ok  { respond($_[0], 200, 'application/json; charset=utf-8', $JSON->encode({ ok => JSON::PP::true, data => $_[1] })); }
sub json_err { respond($_[0], 200, 'application/json; charset=utf-8', $JSON->encode({ ok => JSON::PP::false, error => $_[1] })); }

sub send_file {
  my ($c, $req, $file) = @_;
  return respond($c, 404, 'text/plain', 'not found') unless defined $file && -f $file;
  my ($ext) = $file =~ /\.(\w+)$/; my $type = $MIME{lc($ext // '')} // 'application/octet-stream';
  my $size = -s $file;
  open(my $f, '<:raw', $file) or return respond($c, 404, 'text/plain', 'x');
  my ($start, $end) = (0, $size - 1); my $code = 200; my %h = ('Accept-Ranges' => 'bytes');
  if (($req->{headers}{range} // '') =~ /bytes=(\d*)-(\d*)/) {
    if (length $1) { $start = $1; $end = length $2 ? $2 : $size - 1; } else { $start = $size - $2; }
    $end = $size - 1 if $end > $size - 1;
    return respond($c, 416, 'text/plain', '', 'Content-Range' => "bytes */$size") if $start > $end;
    $code = 206; $h{'Content-Range'} = "bytes $start-$end/$size";
  }
  my $len = $end - $start + 1;
  my $hdr = "HTTP/1.1 $code OK\r\nContent-Type: $type\r\nContent-Length: $len\r\nCache-Control: no-store\r\nConnection: close\r\n";
  $hdr .= "$_: $h{$_}\r\n" for keys %h;
  print $c $hdr, "\r\n";
  seek($f, $start, 0);
  while ($len > 0) { my $n = read($f, my $chunk, $len > 262144 ? 262144 : $len); last unless $n; print $c $chunk; $len -= $n; }
  close $f;
}

sub url_decode { my $s = shift // ''; $s =~ tr/+/ /; $s =~ s/%([0-9a-fA-F]{2})/chr(hex($1))/ge; return $s; }

sub handle {
  my ($c, $req) = @_;
  my ($path, $qs) = split /\?/, $req->{path}, 2;
  my %q = map { my ($k, $v) = split /=/, $_, 2; (url_decode($k), url_decode($v)) } split /&/, ($qs // '');
  my @p = grep { length } map { url_decode($_) } split m{/}, $path;
  return respond($c, 403, 'text/plain', 'forbidden') unless @p && $p[0] eq $TOKEN;
  shift @p;
  my $body = $req->{body} // '';
  my $in = ($req->{method} eq 'POST' && length $body) ? (eval { $JSON->decode($body) } // {}) : {};
  my $r = $p[0] // 'index.html';

  if ($r eq 'api') {
    my $a = $p[1] // '';
    if ($a eq 'state') {
      my $job = slurp($JOBF); $job = $job ? eval { $JSON->decode($job) } : undef;
      return json_ok($c, { tools => tools(), library => library(), works => works(), job => $job, themes => \%THEMES,
                           busy => ($JOB_PID && kill(0, $JOB_PID)) ? JSON::PP::true : JSON::PP::false });
    }
    return respond($c, 405, 'text/plain', 'POST required')
      unless $req->{method} eq 'POST' || $a eq 'frame';
    if ($a eq 'install') { return start_job('install', \&job_install) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'fetch')   { my $u = $in->{url} // ''; return json_err($c, '链接不正确') unless $u =~ m{^https?://};
                           return start_job('fetch', sub { job_fetch($u) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'pick')    { return start_job('import', \&job_pick) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'import')  { my $f = $in->{path} // ''; return json_err($c, '文件不存在') unless -f $f;
                           return start_job('import', sub { import_file($f) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'analyze') { my ($i, $s, $au) = @$in{qw(id settings audio)};
                           return start_job('build', sub { job_analyze($i, $s, $au) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'wplay')   { my ($w, $v) = @$in{qw(wid volume)};
                           return start_job('play', sub { job_play_work($w, $v) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'wexport') { my $w = $in->{wid};
                           return start_job('export', sub { job_export_work($w) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'wremove') { my $w = read_work($in->{wid} // '');
                           if ($w) { remove_tree($w->{dir}) if index($w->{dir} // '', $TERM) == 0; remove_tree(work_dir($w->{wid})); }
                           return json_ok($c, 1); }
    if ($a eq 'build')   { my ($i, $s, $au) = @$in{qw(id settings audio)};
                           return start_job('build', sub { my $b = build_terminal($i, $s, $au); return { cols => $b->{cols}, rows => $b->{rows}, item => $b->{item} } })
                             ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'play')    { my ($i, $s, $au) = @$in{qw(id settings audio)};
                           return start_job('build', sub { job_play($i, $s, $au) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'export')  { my ($i, $s, $au) = @$in{qw(id settings audio)};
                           return start_job('export', sub { job_export($i, $s, $au) }) ? json_ok($c, 1) : json_err($c, '正在处理上一个任务'); }
    if ($a eq 'cancel')  { kill('TERM', $JOB_PID) if $JOB_PID; return json_ok($c, 1); }
    if ($a eq 'ack')     { unlink $JOBF unless $JOB_PID && kill(0, $JOB_PID); return json_ok($c, 1); }
    if ($a eq 'remove')  { remove_tree(item_dir($in->{id} // '')) if ($in->{id} // '') =~ /^[a-z0-9]+$/i; return json_ok($c, 1); }
    if ($a eq 'clear')   {   # 只清没存成作品的临时画面
                           my %keep = map { ($_->{dir} // '') => 1 } @{ works() };
                           opendir(my $dh, $TERM); for my $d (readdir $dh) { next if $d =~ /^\./; remove_tree("$TERM/$d") unless $keep{"$TERM/$d"}; } closedir $dh;
                           return json_ok($c, 1); }
    if ($a eq 'reveal')  { run_quiet('/usr/bin/open', '-R', $in->{path}) if -e ($in->{path} // ''); return json_ok($c, 1); }
    if ($a eq 'pickaudio') {
      my $f = osa('activate', 'POSIX path of (choose file with prompt "选择一段音频" of type {"public.audio", "public.movie"})');
      return json_err($c, '已取消') unless defined $f && length $f;
      $ALLOW_AUDIO{$f} = 1; return json_ok($c, $f);
    }
    if ($a eq 'allow') { my $f = $in->{path} // ''; $ALLOW_AUDIO{$f} = 1 if -f $f; return json_ok($c, -f $f ? 1 : 0); }
    if ($a eq 'upload') {  # 拖进窗口的文件
      my $name = basename($q{name} // 'video.mp4'); $name =~ s/[^\w.\-\x80-\xff ]/_/g;
      my $id = new_id(); my $dir = item_dir($id); make_path($dir);
      my $f = "$dir/upload-$name"; spit($f, $body);
      my $m = eval { my $mm = { id => $id, title => ($name =~ s/\.[^.]+$//r), source => "drop:$name:" . length($body), file => $f,
                                created => int(time() * 1000), kind => 'file' }; finish_item($mm) };
      if (!$m) { remove_tree($dir); return json_err($c, "$@" || '导入失败'); }
      return json_ok($c, $m);
    }
    if ($a eq 'frame') {   # 预览用的静帧
      my $m = read_meta($q{id} // '') or return respond($c, 404, 'text/plain', '');
      my $t = ($q{t} // 0) + 0; $t = 0 if $t < 0;
      my $w = int($q{w} // 640); $w = 64 if $w < 64; $w = 1280 if $w > 1280;
      my $img = qx_list(which('ffmpeg'), '-nostdin', '-loglevel', 'error', '-ss', $t, '-i', $m->{file}, '-frames:v', '1',
                        '-vf', "scale=$w:-2", '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '3', '-');
      return respond($c, 200, 'image/jpeg', $img);
    }
    return json_err($c, '未知接口');
  }
  if ($r eq 'wthumb') { return send_file($c, $req, work_dir($p[1] // '') . '/thumb.jpg'); }
  if ($r eq 'thumb') { return send_file($c, $req, item_dir($p[1] // '') . '/thumb.jpg'); }
  if ($r eq 'media') { my $m = read_meta($p[1] // ''); return send_file($c, $req, $m ? $m->{file} : undef); }
  if ($r eq 'audio') { my $f = $q{f} // ''; return $ALLOW_AUDIO{$f} ? send_file($c, $req, $f) : respond($c, 403, 'text/plain', ''); }
  if ($r eq 'lut')   { return send_file($c, $req, "$RES/glyph_table.bin"); }
  my $rel = join('/', @p) || 'index.html';
  return respond($c, 403, 'text/plain', '') if $rel =~ /\.\./;
  return send_file($c, $req, "$RES/ui/$rel");
}

sub read_request {
  my $c = shift;
  my $line = <$c>; return undef unless defined $line;
  my ($method, $path) = $line =~ /^(\w+)\s+(\S+)/ or return undef;
  my %h;
  while (my $l = <$c>) { $l =~ s/\r?\n$//; last if $l eq ''; my ($k, $v) = split /:\s*/, $l, 2; $h{lc $k} = $v; }
  my $body = '';
  my $len = $h{'content-length'} // 0;
  while ($len > 0) { my $n = read($c, my $chunk, $len > 1048576 ? 1048576 : $len); last unless $n; $body .= $chunk; $len -= $n; }
  return { method => $method, path => $path, headers => \%h, body => $body };
}

# ---------------------------------------------------------------- 主循环
my $srv = IO::Socket::INET->new(LocalAddr => '127.0.0.1', LocalPort => ($ENV{ACV_PORT} || 0), Proto => 'tcp', Listen => 16, ReuseAddr => 1)
  or die "无法启动本地服务：$!\n";
my $portfile = shift @ARGV // "$SUP/port";
spit($portfile, $srv->sockport . "/$TOKEN");
unlink $JOBF;
my $parent = getppid();
my $sel = IO::Select->new($srv);
$SIG{PIPE} = 'IGNORE';
$SIG{TERM} = $SIG{INT} = sub { kill('TERM', $JOB_PID) if $JOB_PID; exit 0; };
while (1) {
  if ($sel->can_read(1)) {
    my $c = $srv->accept or next;
    binmode $c; $c->autoflush(0);
    my $req = eval { local $SIG{ALRM} = sub { die "timeout\n" }; alarm 30; my $r = read_request($c); alarm 0; $r };
    if ($req) { eval { handle($c, $req); 1 } or eval { respond($c, 500, 'text/plain', "$@") }; }
    close $c;
  }
  while ((my $k = waitpid(-1, WNOHANG)) > 0) { $JOB_PID = undef if $JOB_PID && $k == $JOB_PID; }
  # 窗口进程退出后，后台也退出
  if (!$ENV{ACV_PORT} && getppid() != $parent) { kill('TERM', $JOB_PID) if $JOB_PID; exit 0; }
}
