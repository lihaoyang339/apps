#!/bin/bash
# 字符影院：启动本地后台，再打开原生设置窗口
RES="$(cd "$(dirname "$0")" && pwd)"
umask 077
SUP="${ACV_HOME:-$HOME/Library/Application Support/字符影院}"
mkdir -p "$SUP"
PORTFILE="$SUP/port"
rm -f "$PORTFILE"
/usr/bin/perl "$RES/server.pl" "$PORTFILE" > "$SUP/server.log" 2>&1 &
for _ in $(seq 1 80); do [ -s "$PORTFILE" ] && break; sleep 0.1; done
if [ ! -s "$PORTFILE" ]; then
    /usr/bin/osascript -e 'display alert "字符影院无法启动" message "本地服务没有启动，详情见 ~/Library/Application Support/字符影院/server.log"'
    exit 1
fi
URL="http://127.0.0.1:$(cat "$PORTFILE")/"
# exec：窗口进程继承本 App 的身份（程序坞图标、名字）；它退出时后台会自动退出
exec /usr/bin/osascript -l JavaScript "$RES/window.js" "$URL"
