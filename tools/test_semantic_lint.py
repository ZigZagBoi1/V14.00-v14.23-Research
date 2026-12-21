"""Run the semantic lint's self-test (tools/tests/test_semantic_lint.js) in the bounded suite.

The self-test needs node and nothing else: no galberik checkout, no console, no network. It runs
each rule of tools/tests/semantic_lint.js on the smallest plan that shows the historical mistake
(SESSION_2026-12-14 2n/2o/5.2, 6.1, 2f/3) and on the plan that is right, and pins the source of the
PM4 count convention. The p9xx dry-runs that use the lint on the real payloads need the galberik
checkout and are run by hand: node tools/tests/test_p9xx_*_logic.js.
"""

from __future__ import annotations

from pathlib import Path
import shutil
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
SELFTEST = ROOT / "tools" / "tests" / "test_semantic_lint.js"


@unittest.skipUnless(shutil.which("node"), "node not installed")
class SemanticLintSelfTest(unittest.TestCase):
    def test_every_rule_flags_its_historical_mistake_and_passes_the_right_plan(self):
        proc = subprocess.run(["node", str(SELFTEST)], cwd=ROOT, capture_output=True, text=True, timeout=120, check=False)
        self.assertEqual(proc.returncode, 0, proc.stdout[-4000:] + proc.stderr[-2000:])
        self.assertRegex(proc.stdout, r"\n(\d+) checks, 0 failed\s*$")
        for rule in ("store-needs-write", "pm4-count", "errno-after-minus1"):
            self.assertIn("PASS: " + rule, proc.stdout)


if __name__ == "__main__":
    unittest.main()
