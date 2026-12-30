import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import main
import dev_app


class PromptReloadTest(unittest.TestCase):
    def test_reload_and_reject_broken_edit(self):
        source = main._prompt_file.read_bytes()
        original = main.BUILD_ID
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "agents.md"
            with patch.object(main, "_prompt_file", path):
                try:
                    path.write_bytes(source.replace(b"## SHARED_REPLY", b"## SHARED_REPLY\nreload-marker"))
                    dev_app.refresh()
                    self.assertIn("reload-marker", main.SYSTEM_PROMPT)
                    self.assertIn("reload-marker", main.NOTE_SYSTEM_PROMPT)
                    current = main.BUILD_ID
                    self.assertNotEqual(current, original)
                    self.assertEqual(current, main.build_id(main.DEPENDENCIES))
                    path.write_bytes(b"## INVALID")
                    with self.assertLogs(level="ERROR"):
                        dev_app.refresh()
                    self.assertEqual(main.BUILD_ID, current)
                    self.assertIn("reload-marker", main.SYSTEM_PROMPT)
                finally:
                    path.write_bytes(source)
                    dev_app.refresh()
        self.assertEqual(main.BUILD_ID, original)
