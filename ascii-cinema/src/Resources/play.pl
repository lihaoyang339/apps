#!/usr/bin/perl
# ==============================================================
#  字符影院 · 终端播放器 v2
#
#  只依赖 macOS 自带的 /usr/bin/perl 与 /usr/bin/afplay。
#  帧数据 frames.gz（ACV2 格式）边解压边播放，常量内存。
#
#  帧格式：头部一行（ACV3 = 每帧存与上一帧的异或差，压缩率更高）
#      ACV3 <列> <行> <帧间隔微秒> <类型> <前景色> <背景色>\n
#  类型 A = 只有字符（固定前景/背景色）
#       C = 字符 + 每格前景色（256 色）
#       F = 满字符：每格上半色 + 下半色，用 ▀ 显示
#  之后每帧定长：A 为 列×行 字节；C 为 字符 + 颜色；F 为 上色 + 下色。
#
#  播放中：空格 / p 暂停·继续，q 退出（Ctrl-C 也可以）
#  参数：--check  --no-audio  --no-enlarge  --start 秒  --duration 秒
#        --audio-offset-ms 毫秒
# ==============================================================
use strict;
use warnings;
use Time::HiRes qw(time sleep);
use File::Basename qw(dirname);
use Cwd qw(abs_path);
use Getopt::Long qw(GetOptions);
use IO::Uncompress::AnyUncompress qw($AnyUncompressError);
use IO::Select;

binmode(STDOUT);
$| = 1;

my $HERE   = dirname(abs_path($0));
my $FRAMES = -f "$HERE/frames.bz2" ? "$HERE/frames.bz2" : "$HERE/frames.gz";
my $AUDIO  = "$HERE/audio.m4a";
my $AFPLAY = '/usr/bin/afplay';

# ---------------------------------------------------------------- 配置
my %CONF = (title => '字符视频', volume => 1);
if (open(my $c, '<', "$HERE/play.conf")) {
    while (<$c>) { chomp; $CONF{$1} = $2 if /^(\w+)=(.*)$/; }
    close $c;
}

# ---------------------------------------------------------------- 参数
my ($o_check, $o_noaudio, $o_noenl, $o_start, $o_dur, $o_off) = (0, 0, 0, 0, 0, 0);
GetOptions('check' => \$o_check, 'no-audio' => \$o_noaudio, 'no-enlarge' => \$o_noenl,
           'start=f' => \$o_start, 'duration=f' => \$o_dur, 'audio-offset-ms=i' => \$o_off)
    or die "参数不正确\n";

# ---------------------------------------------------------------- 帧流
my ($FH, $COLS, $ROWS, $CLK, $KIND, $FG0, $BG0, $CELLS, $REC, $PEND, $DELTA, $PREV, $FLAG, $PAY);

sub open_frames {
    $FH = IO::Uncompress::AnyUncompress->new($FRAMES, MultiStream => 1) or die "无法打开帧数据：$AnyUncompressError\n";
    my ($head, $b) = ('', '');
    while (read($FH, $b, 1) == 1) { $head .= $b; last if $b eq "\n"; }
    $head =~ /^ACV([234]) (\d+) (\d+) (\d+) ([ACF]) (-?\d+) (-?\d+)\n$/ or die "帧数据头部不正确\n";
    ($DELTA, $COLS, $ROWS, $CLK, $KIND, $FG0, $BG0) = ($1 >= 3, $2, $3, $4 / 1e6, $5, $6, $7);
    $FLAG = ($1 == 4) ? 1 : 0;      # ACV4：每帧前多 1 字节，1 = 关键帧（不是差值）
    $CELLS = $COLS * $ROWS;
    $REC = $KIND eq 'A' ? $CELLS : 2 * $CELLS;
    $PAY = $REC; $REC += $FLAG;
    $PEND = '';
    $PREV = "\0" x $PAY;
}

sub next_frame {
    while (length($PEND) < $REC) {
        my $chunk = '';
        my $n = read($FH, $chunk, 262144);
        last if !$n;
        $PEND .= $chunk;
    }
    return undef if length($PEND) < $REC;
    my $r = substr($PEND, 0, $REC, '');
    if ($FLAG) { my $k = substr($r, 0, 1, ''); return $PREV = $r if $k eq "\1"; }
    return $r unless $DELTA;
    return $PREV = $PREV ^ $r;     # ACV3/4：每帧只存和上一帧的差（异或）
}

# ---------------------------------------------------------------- 终端
sub term_size {
    my $out = `stty size 2>/dev/null < /dev/tty`;
    return ($2 + 0, $1 + 0) if defined $out && $out =~ /^(\d+)\s+(\d+)/;
    return ($ENV{COLUMNS} + 0, $ENV{LINES} + 0)
        if ($ENV{COLUMNS} // '') =~ /^\d+$/ && ($ENV{LINES} // '') =~ /^\d+$/;
    return (80, 24);
}

sub enlarge_window {
    return unless ($ENV{TERM_PROGRAM} // '') eq 'Apple_Terminal';
    my $tty = `tty 2>/dev/null`;
    return unless defined $tty && $tty =~ m{^(/dev/\S+)};
    my $t = $1;
    my $want_c = $COLS + 4; my $want_r = $ROWS + 2;
    my $scpt = <<"AS";
tell application "Terminal"
  repeat with w in windows
    repeat with t in tabs of w
      try
        if (tty of t) is "$t" then
          set number of columns of w to $want_c
          set number of rows of w to $want_r
          return "ok"
        end if
      end try
    end repeat
  end repeat
end tell
AS
    open(my $p, '|-', '/usr/bin/osascript >/dev/null 2>&1') or return;
    print $p $scpt;
    close $p;
}

# 按键：原始模式读键盘
my $SEL = IO::Select->new(\*STDIN);
my $STTY;
sub keys_on  { return unless -t STDIN; chomp(my $g = `stty -g < /dev/tty 2>/dev/null`); return unless $g;
               $STTY = $g; system('stty -icanon -echo min 0 time 0 < /dev/tty 2>/dev/null'); }
sub keys_off { return unless $STTY; system("stty '$STTY' < /dev/tty 2>/dev/null"); $STTY = undef; }
END { keys_off(); }
sub read_keys {
    return '' unless $STTY;
    my $s = '';
    while ($SEL->can_read(0)) { my $b; my $n = sysread(STDIN, $b, 64); last unless $n; $s .= $b; }
    return $s;
}

# ---------------------------------------------------------------- 画面
sub pick {
    my ($total, $want) = @_;
    return [0 .. $total - 1] if $want >= $total;
    return [0] if $want <= 1;
    my $step = ($total - 1) / ($want - 1);
    return [map { int($_ * $step + 0.5) } 0 .. $want - 1];
}

my (@PR, @PC, $PADL, $PADR, $PADT, $PADB, $SCOLS, $SROWS);
sub layout {
    my ($cols, $rows) = @_;
    my $s = $cols / $COLS; my $sv = $rows / $ROWS;
    $s = $sv if $sv < $s; $s = 1 if $s > 1;
    my $tc = int($COLS * $s + 0.5) || 1; my $tr = int($ROWS * $s + 0.5) || 1;
    $tc = $cols if $tc > $cols; $tr = $rows if $tr > $rows;
    @PC = @{ pick($COLS, $tc) }; @PR = @{ pick($ROWS, $tr) };
    $PADL = int(($cols - $tc) / 2); $PADR = $cols - $tc - $PADL;
    $PADT = int(($rows - $tr) / 2); $PADB = $rows - $tr - $PADT;
    ($SCOLS, $SROWS) = ($cols, $rows);
}

my $HALF = "\xe2\x96\x80";   # ▀
my @FGE = map { "\e[38;5;${_}m" } 0 .. 255;
my @BGE = map { "\e[48;5;${_}m" } 0 .. 255;
my $BASE = '';               # 每行留白处用的底色
my $IDENT;                   # 不缩放时的快速路径

sub render {
    my ($rec) = @_;
    my $blank = (' ' x $SCOLS);
    my @out;
    push @out, $BASE . $blank for 1 .. $PADT;
    my $lp = ' ' x $PADL; my $rp = ' ' x $PADR;
    if ($KIND eq 'A') {
        for my $r (@PR) {
            my $line = substr($rec, $r * $COLS, $COLS);
            $line = join('', map { substr($line, $_, 1) } @PC) unless $IDENT;
            push @out, $lp . $line . $rp;
        }
    } elsif ($KIND eq 'C') {
        my $ch = substr($rec, 0, $CELLS); my @fg = unpack('C*', substr($rec, $CELLS));
        for my $r (@PR) {
            my $o = $r * $COLS; my $last = -1; my $s = $lp;
            for my $c (@PC) {
                my $f = $fg[$o + $c];
                if ($f != $last) { $s .= $FGE[$f]; $last = $f; }
                $s .= substr($ch, $o + $c, 1);
            }
            push @out, $s . $rp;
        }
    } else {
        my @t = unpack('C*', substr($rec, 0, $CELLS)); my @b = unpack('C*', substr($rec, $CELLS));
        for my $r (@PR) {
            my $o = $r * $COLS; my ($lf, $lb) = (-1, -1); my $s = $BASE . $lp;
            for my $c (@PC) {
                my $i = $o + $c;
                if ($t[$i] != $lf) { $s .= $FGE[$t[$i]]; $lf = $t[$i]; }
                if ($b[$i] != $lb) { $s .= $BGE[$b[$i]]; $lb = $b[$i]; }
                $s .= $HALF;
            }
            push @out, $s . $BASE . $rp;
        }
    }
    push @out, $BASE . $blank for 1 .. $PADB;
    return join("\n", @out);
}

# ---------------------------------------------------------------- 自检
open_frames();
if ($o_check) {
    my $n = 0; $n++ while defined next_frame();
    printf "标题      : %s\n画面      : %d 列 × %d 行，类型 %s\n帧数/时长 : %d 帧 / %.2f 秒\n音轨      : %s\n",
        $CONF{title}, $COLS, $ROWS, $KIND, $n, $n * $CLK, (-s $AUDIO ? 'audio.m4a' : '无');
    exit 0;
}

# ---------------------------------------------------------------- 播放
my $tty = -t STDOUT ? 1 : 0;
enlarge_window() if $tty && !$o_noenl;
sleep(0.3) if $tty && !$o_noenl;
my ($tc, $tr) = term_size();
layout($tc, $tr);
$IDENT = (@PC == $COLS) ? 1 : 0;

if ($KIND eq 'F') { $BASE = "\e[0m\e[40m"; }
my $colors = "\e[0m";
if ($KIND eq 'A' || $KIND eq 'C') {
    $colors .= $BG0 >= 0 ? $BGE[$BG0] : "\e[40m";
    $colors .= $FG0 >= 0 ? $FGE[$FG0] : "\e[97m";
} else { $colors .= "\e[40m"; }
$BASE = $colors if $KIND ne 'F';
$BASE = '' if $KIND eq 'A';    # A 类型颜色全程不变，不必每行重设

if ($tty) {
    print "播放中：空格 暂停/继续，q 退出。\n";
    if ($tc < $COLS || $tr < $ROWS) {
        print "提示：窗口 ${tc}×${tr} 小于画面 ${COLS}×${ROWS}，会自动缩小。按 ⌘- 调小字号可以看到更多细节。\n";
    }
    sleep(0.9);
}

my ($stop, $resized) = (0, 0);
local $SIG{INT}   = sub { $stop = 1 };
local $SIG{TERM}  = sub { $stop = 1 };
local $SIG{PIPE}  = sub { $stop = 1 };
local $SIG{WINCH} = sub { $resized = 1 };

my $apid;
sub start_audio {
    return if $o_noaudio || !-s $AUDIO || !-x $AFPLAY;
    my $pid = fork();
    return unless defined $pid;
    if ($pid == 0) {
        open(STDOUT, '>', '/dev/null'); open(STDERR, '>', '/dev/null');
        exec($AFPLAY, '-v', $CONF{volume}, $AUDIO) or exit 127;
    }
    $apid = $pid;
}

my $restore = 0;
eval {
    if ($tty) { print "\e[?1049h\e[?25l\e[H\e[2J", $colors; $restore = 1; keys_on(); }
    start_audio() if $o_off <= 0;
    sleep(-$o_off / 1000) if $o_off < 0;
    my $t0 = time();
    my $skip = int($o_start / $CLK);
    my $want = $o_dur > 0 ? int($o_dur / $CLK + 0.5) : undef;
    my ($slot, $frame) = (0, next_frame());
    $frame = next_frame() while $skip-- > 0 && defined $frame;

    my $pause = sub {
        my $p0 = time();
        kill('STOP', $apid) if $apid;
        print "\e[${SROWS};1H\e[0m\e[7m ‖ 已暂停    空格 继续    q 退出 \e[27m", $colors;
        while (!$stop) {
            my $k = read_keys();
            if ($k =~ /q/i) { $stop = 1; last }
            last if $k =~ /[ p\r\n]/i;
            sleep(0.05);
        }
        kill('CONT', $apid) if $apid;
        $t0 += time() - $p0;
        print "\e[0m\e[2J", $colors;
    };
    my $poll = sub {
        my $k = read_keys();
        return unless length $k;
        if ($k =~ /q/i) { $stop = 1; return }
        $pause->() if $k =~ /[ p]/i;
    };

    while (!$stop && defined $frame) {
        last if defined $want && $slot >= $want;
        $poll->() if $tty;
        last if $stop;
        if ($resized) {
            $resized = 0; my ($c2, $r2) = term_size();
            if ($c2 != $SCOLS || $r2 != $SROWS) {
                layout($c2, $r2); $IDENT = (@PC == $COLS) ? 1 : 0;
                print "\e[0m\e[2J", $colors;
            }
        }
        if ($o_off > 0 && !$apid && time() - $t0 >= $o_off / 1000) { start_audio(); }
        my $late = time() - ($t0 + $slot * $CLK);
        if ($tty && $late > $CLK) {
            $slot++;                       # 落后一整帧：丢帧追赶
        } else {
            print $tty ? "\e[H" : '', render($frame), $tty ? '' : "\n";
            if ($CONF{still} && $tty) {      # 照片：画一次，停住，q 或回车退出
                while (!$stop) {
                    my $k = read_keys();
                    if ($k =~ /q/i || $k =~ /[\r\n]/) { $stop = 1; last }
                    if ($resized) {
                        $resized = 0; my ($c2, $r2) = term_size();
                        layout($c2, $r2); $IDENT = (@PC == $COLS) ? 1 : 0;
                        print "\e[0m\e[2J", $colors, "\e[H", render($frame);
                    }
                    sleep(0.05);
                }
                last;
            }
            $slot++;
            while (!$stop) {
                my $left = $t0 + $slot * $CLK - time();
                last if $left <= 0;
                sleep($left > 0.04 ? 0.04 : $left);
                $poll->() if $tty;
            }
        }
        $frame = next_frame();
    }
};
my $err = $@;
keys_off();
if ($apid) { kill('CONT', $apid); kill('TERM', $apid); waitpid($apid, 0); }
if ($restore) { print "\e[0m\e[?25h\e[?1049l"; }
print STDERR "播放出错：$err" if $err;
if ($tty && !$CONF{still}) { print "播放结束。按回车键关闭……"; my $x = <STDIN>; }
exit 0;
