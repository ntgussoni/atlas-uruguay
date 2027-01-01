"""What the weekly update does when the servers of Montevideo do not answer."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import refresh


class Refresh(unittest.TestCase):
    def update(self, broken=None):
        """Run everything with invented scripts. Returns the scripts that ran, the public files and the output for the workflow."""
        with tempfile.TemporaryDirectory() as folder:
            public, output, ran = Path(folder) / "data", Path(folder) / "output", []
            public.mkdir()
            (public / "atlas.json").write_text("published")

            def run(script, *args):
                ran.append(" ".join([script, *args]))
                if script == broken:
                    raise subprocess.CalledProcessError(1, script)
                if script == "ingest.py":
                    (public / "atlas.json").write_text("new")
                    (public / "extra.json").write_text("new")
            # The last builders of a normal run read real files, so it stops there.
            with mock.patch.object(refresh, "run", run), mock.patch.object(refresh, "PUBLIC", public), mock.patch("sys.argv", ["refresh.py"]), \
                    mock.patch.object(refresh.subprocess, "run", lambda command, **_: ran.append(" ".join(command[1:]))), mock.patch.dict("os.environ", GITHUB_OUTPUT=str(output)):
                if broken:
                    refresh.main()
                else:
                    self.assertTrue(refresh.montevideo([]))
            return ran, {p.name: p.read_text() for p in public.iterdir()}, output.read_text() if output.exists() else ""

    def test_an_outage_keeps_the_city_and_updates_the_country(self):
        ran, files, output = self.update("ingest-transit.py")
        self.assertEqual(files, {"atlas.json": "published"})
        self.assertEqual(ran, ["ingest.py", "ingest-context.py", "ingest-transit.py", "-m atlas_data site", "build-satellite.py", "build-moisture.py", "build-explorer.py --catalog-only", "build-profiles.py"])
        self.assertEqual(output, "montevideo=failure\n")

    def test_new_data_stays_when_every_script_works(self):
        ran, files, output = self.update()
        self.assertEqual((files["atlas.json"], ran[-1], output), ("new", "ingest-services.py", ""))


if __name__ == "__main__":
    unittest.main()
