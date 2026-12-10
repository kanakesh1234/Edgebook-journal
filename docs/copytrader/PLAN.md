cd ~/ox-test
git branch --show-current        # should say feat/copytrader-multi-firm
mkdir -p docs/copytrader/evidence/phase1
pbpaste > docs/copytrader/PLAN.md
git add docs/copytrader/PLAN.md
git commit -m "docs: copytrader master plan"