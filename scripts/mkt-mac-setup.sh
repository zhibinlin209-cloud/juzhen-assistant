#!/bin/bash
# 营销部电脑（苹果）一次性设置：在仓库根目录跑  bash scripts/mkt-mac-setup.sh
# 做三件事，让这台电脑上的 Claude 只能改 bot/mkt/（营销部驾驶舱的页面和接口），动不了林总的驾驶舱和其他代码：
#   1. 放一个 .mkt-mode 标记（CLAUDE.md 看到它就按「营销部电脑」的规矩干活）
#   2. .claude/settings.local.json：Claude Code 禁止改 bot/mkt/ 以外的文件
#   3. git 提交前检查：改了 bot/mkt/ 以外的文件就不让提交
# 撤销：删掉 .mkt-mode、.claude/settings.local.json、.git/hooks/pre-commit
set -e
cd "$(git rev-parse --show-toplevel)"
echo "营销部电脑 $(date '+%F')" > .mkt-mode
mkdir -p .claude
DENY=""
for p in /AGENTS.md /CLAUDE.md /README.md /build.py /.gitignore /bot/index.js /bot/package.json /bot/test.js /bot/test-db.js "/bot/lib/**" "/bot/cockpit/**" "/bot/cloud/**" "/extension/**" "/shared/**" "/web/**" "/scripts/**" "/tools/**" "/report/**" "/dianping-collector/**" "/.claude/**" "/.git/**" /.mkt-mode; do
  for t in Edit Write; do DENY="$DENY\"$t($p)\","; done
done
cat > .claude/settings.local.json <<EOF
{
  "permissions": {
    "deny": [${DENY%,}]
  }
}
EOF
cat > .git/hooks/pre-commit <<'EOF'
#!/bin/bash
# 营销部电脑：只许提交 bot/mkt/ 里的改动（scripts/mkt-mac-setup.sh 装的）
bad=$(git diff --cached --name-only | grep -v '^bot/mkt/' || true)
if [ -n "$bad" ]; then
  echo "这台是营销部电脑，只能改 bot/mkt/ 里的文件。下面这些不能提交（要改请找林总）："
  echo "$bad"
  exit 1
fi
EOF
chmod +x .git/hooks/pre-commit
echo "好了：这台电脑上的 Claude 现在只能改 bot/mkt/。"
