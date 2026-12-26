#!/usr/bin/env python3
"""Pin the generated progress artifacts to the rubric data."""

import unittest

from tools import render_progress


class RenderProgressTests(unittest.TestCase):
    EXPECTED = frozenset({
        render_progress.ROOT / 'findings/images/research_progress.svg',
        render_progress.ROOT / 'README.md',
    })

    def test_generated_artifacts_match_the_rendered_rubric(self):
        rendered = render_progress.render()
        self.assertEqual(set(rendered), self.EXPECTED,
                         'RESEARCH_PROGRESS markers or generated artifacts are missing')
        for path, content in rendered.items():
            self.assertEqual(path.read_text(encoding="utf-8"), content,
                             str(path.relative_to(render_progress.ROOT)))


if __name__ == "__main__":
    unittest.main()
