"""Refresh public report aggregates, context snapshots, and Hechos."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parent / "public/data"


def run(script, *args):
    subprocess.run([sys.executable, str(ROOT / script), *args], check=True)


def montevideo(source_args, offline=False, gtfs=False):
    """Download the reports, places and stops of Montevideo. They feed each other, so they change together or not at all."""
    with tempfile.TemporaryDirectory() as folder:
        kept = Path(folder) / "data"
        # A first run has nothing published to go back to.
        published = PUBLIC.exists()
        if published:
            shutil.copytree(PUBLIC, kept)
        try:
            for script in ("ingest.py", "ingest-context.py", "ingest-transit.py", "ingest-amenities.py", "ingest-services.py"):
                run(script, *source_args)
            if gtfs:
                run("ingest-gtfs.py", *(source_args if offline else ["--refresh"]))
            return True
        except subprocess.CalledProcessError:
            if offline or not published:
                raise
            # A script can fail after another one wrote its files. All of them go back to the published edition.
            shutil.rmtree(PUBLIC)
            shutil.copytree(kept, PUBLIC)
            print("::warning title=Datos de Montevideo::No se pudieron actualizar. Se conserva la edición publicada y sigue el resto del país.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("montevideo=failure\n")
            return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use only cached source files")
    parser.add_argument("--padrones", action="store_true", help="Refresh the cadastral snapshot as well")
    parser.add_argument("--gtfs", action="store_true", help="Import authenticated STM GTFS (requires credentials or offline cache)")
    args = parser.parse_args()
    if args.offline and args.padrones:
        parser.error("Rebuild cached cadastral files separately with ingest-padrones.py --cache")
    source_args = ["--offline"] if args.offline else []
    city = montevideo(source_args, args.offline, args.gtfs)
    if city:
        try:
            run("ingest-stop-times.py", *source_args)
        except subprocess.CalledProcessError:
            # The published timetable stays, with its date on screen. The other sources still refresh.
            print("::warning title=Horarios por parada::No se pudieron actualizar. Se conserva la edición publicada.", flush=True)
            # Lets the workflow end in error after publishing the rest.
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("paradas=failure\n")
    if city and not args.offline:
        try:
            run("build-traffic.py", "--refresh")
        except subprocess.CalledProcessError:
            # The published snapshot stays, with its dates on screen. The other sources still refresh.
            print("::warning title=Tránsito::No se pudo revisar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("transito=failure\n")
        try:
            run("build-sidewalks.py", "--refresh")
        except subprocess.CalledProcessError:
            # The published survey stays, with its dates on screen. The other sources still refresh.
            print("::warning title=Veredas::No se pudo revisar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("veredas=failure\n")
        try:
            run("build-sidewalk-plan.py", "--refresh")
        except subprocess.CalledProcessError:
            # The published list stays, with its date on screen. The other sources still refresh.
            print("::warning title=Plan Veredas::No se pudo revisar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("plan_veredas=failure\n")
    if not args.offline:
        try:
            # The weekly database run checks the official sources. This reads its last published release.
            subprocess.run([sys.executable, "-m", "atlas_data", "site"], cwd=ROOT.parent / "pipelines", check=True)
        except subprocess.CalledProcessError:
            # The published national map stays, with its dates on screen. The other sources still refresh.
            print("::warning title=Mapa del país::No se pudo actualizar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("pais=failure\n")
    if args.padrones:
        if city:
            run("ingest-padrones.py", "--refresh", "--replace-snapshot")
            run("ingest-valuations.py")
        try:
            # Cuts the parcels of the whole country and leaves them in the bucket that the site reads. It ends at once when nothing changed.
            subprocess.run([sys.executable, "-m", "atlas_data", "parcels"], cwd=ROOT.parent / "pipelines", check=True)
        except subprocess.CalledProcessError:
            print("::warning title=Padrones del país::No se pudieron actualizar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("padrones=failure\n")
    if not args.offline:
        try:
            run("build-satellite.py")
        except subprocess.CalledProcessError:
            # The published list stays, and its images are still at NASA. The other sources still refresh.
            print("::warning title=Imágenes satelitales::No se pudo revisar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("satelite=failure\n")
        try:
            run("build-moisture.py")
        except subprocess.CalledProcessError:
            # The published comparison stays, with its week on screen. The other sources still refresh.
            print("::warning title=Humedad del suelo::No se pudo revisar. Se conserva la edición publicada.", flush=True)
            if output := os.environ.get("GITHUB_OUTPUT"):
                with open(output, "a", encoding="utf-8") as file:
                    file.write("humedad=failure\n")
    if not city:
        # The results about Montevideo already match its published data. Only the list of sources has news.
        run("build-explorer.py", "--catalog-only")
        run("build-profiles.py")
        return
    run("build-action.py")
    run("build-heatmaps.py")
    run("build-security.py", *source_args)
    run("build-facts.py")
    run("build-sidewalk-facts.py")
    run("urban.py", *source_args)
    if not args.offline:
        # urban.json records the revision of urban.py, so its two sources are saved from here.
        import originals
        import urban
        for name in urban.LAYERS:
            layer = json.loads((urban.ROOT / f"public/data/urban-{name}.geojson").read_text(encoding="utf-8"))
            originals.keep(layer["resourceUrl"], urban.CACHE / f"urban-{name}.json")
    run("build-explorer.py")
    run("build-profiles.py")


if __name__ == "__main__":
    main()
