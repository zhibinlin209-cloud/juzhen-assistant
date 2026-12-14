#!/bin/bash
# 机器人自动更新：每 5 分钟看一次 GitHub 上的 bot/ 有没有新版本
# 有就：语法检查 → 备份 → 替换 → 重启 → 25 秒后检查，失败自动回滚
# 只动 /opt/xiju-bot/app，不碰工作台
set -uo pipefail
R=zhibinlin209-cloud/juzhen-assistant
B=/opt/xiju-bot; A=$B/app; L=$B/data/update.log; S0=$B/data/.deployed-sha
T=$(mktemp -d); trap 'rm -rf $T' EXIT
log() { echo "$(date '+%F %T') $*" >> $L; }
# 仓库改私密后（林总 12-11）：有 data/gh-token（林总在群里发「GitHub令牌 …」录的只读令牌）就带上它，令牌写进临时头文件，不出现在命令行和日志里
TK=$B/data/gh-token; H=$T/h; : > $H; [ -s $TK ] && printf 'Authorization: Bearer %s\n' "$(head -1 $TK | tr -d '\r\n ')" > $H
SHA=$(curl -fsS --max-time 15 -H @$H -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/$R/commits/main 2>/dev/null || true)
if [ -n "$SHA" ] && [ "$SHA" = "$(cat $S0 2>/dev/null)" ]; then exit 0; fi
# 同一个版本失败（语法不过/启动失败回滚）最多重试 3 次，免得一直重启；以前是一失败就再也不试了
F=$B/data/.fail-${SHA:-none}; NF=$(cat $F 2>/dev/null || echo 0)
if [ -n "$SHA" ] && [ "$NF" -ge 3 ]; then echo "$SHA" > $S0; log "版本 ${SHA:0:7} 已失败 3 次，不再试，等下一个版本"; exit 0; fi
REF=${SHA:-refs/heads/main}
if [ -s $H ]; then U=https://api.github.com/repos/$R/tarball/$REF; else U=https://codeload.github.com/$R/tar.gz/$REF; fi
curl -fsSL --max-time 240 -H @$H $U -o $T/s.tgz || { log "下载失败（$REF），下次再试"; exit 0; }
tar -xzf $T/s.tgz -C $T || exit 0
S=$(ls -d $T/*/bot 2>/dev/null | head -1); [ -n "$S" ] || exit 0
h() { (cd $1 && cat index.js package.json lib/*.js cockpit/* mkt/* rd/*.js rd/*.html rd/seed/* 2>/dev/null | sha256sum | cut -c1-16); }
NEW=$(h $S); OLD=$(h $A)
[ "$NEW" = "$OLD" ] && { [ -n "$SHA" ] && echo "$SHA" > $S0; exit 0; }
# 营销部的 bot/mkt/ 不做语法关卡：那边写错只会让营销部页面/接口不能用（web.js 里 try 着加载），不能挡住老板这边的更新（林总 12-08）
for f in $S/index.js $S/lib/*.js $S/rd/*.js; do $B/node/bin/node --check "$f" 2>>$L || { log "新版本 $NEW 语法检查没过，不更新"; echo $((NF+1)) > $F; exit 0; }; done
rm -rf $B/app.prev && cp -a $A $B/app.prev
cp $S/index.js $S/package.json $A/ && cp $S/lib/*.js $A/lib/ && { [ -d $S/cockpit ] && mkdir -p $A/cockpit && cp $S/cockpit/* $A/cockpit/ || true; } && { [ -d $S/mkt ] && mkdir -p $A/mkt && cp $S/mkt/* $A/mkt/ || true; } && { [ -d $S/rd ] && mkdir -p $A/rd/seed && cp $S/rd/*.js $S/rd/*.html $A/rd/ && cp $S/rd/seed/* $A/rd/seed/ || true; }
if ! cmp -s $S/package.json $B/app.prev/package.json; then (cd $A && PATH=$B/node/bin:$PATH npm install --omit=dev --no-audit --no-fund --registry=https://registry.npmmirror.com >/dev/null 2>&1) || log "依赖安装出错"; fi
[ -f $S/cloud/update.sh ] && ! cmp -s $S/cloud/update.sh $B/update.sh && install -m 755 $S/cloud/update.sh $B/update.sh
systemctl restart xiju-bot; sleep 25
if systemctl is-active -q xiju-bot && ! tail -5 $B/data/bot.log | grep -q '启动失败'; then log "已更新到 $NEW（${SHA:0:7}）"; [ -n "$SHA" ] && echo "$SHA" > $S0; rm -f $B/data/.fail-*
else rm -rf $A && mv $B/app.prev $A && systemctl restart xiju-bot; echo $((NF+1)) > $F; log "更新到 $NEW 启动失败，已回滚到上一版（第 $((NF+1)) 次）：$(tail -3 $B/data/bot.log | tr '\n' ' ' | cut -c1-300)"; fi
