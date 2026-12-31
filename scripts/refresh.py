"""Refresh public report aggregates, context snapshots, and Hechos."""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def run(script, *args):
    subprocess.run([sys.executable, str(ROOT / script), *args], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use only cached source files")
    parser.add_argument("--padrones", action="store_true", help="Refresh the cadastral snapshot as well")
    parser.add_argument("--gtfs", action="store_true", help="Import authenticated STM GTFS (requires credentials or offline cache)")
    args = parser.parse_args()
    if args.offline and args.padrones:
        parser.error("Rebuild cached cadastral files separately with ingest-padrones.py --cache")
    source_args = ["--offline"] if args.offline else []
    run("ingest.py", *source_args)
    run("ingest-context.py", *source_args)
    run("ingest-transit.py", *source_args)
    run("ingest-amenities.py", *source_args)
    run("ingest-services.py", *source_args)
    if args.gtfs:
        run("ingest-gtfs.py", *(source_args if args.offline else ["--refresh"]))
    try:
        run("ingest-stop-times.py", *source_args)
    except subprocess.CalledProcessError:
        # The published timetable stays, with its date on screen. The other sources still refresh.
        print("::warning title=Horarios por parada::No se pudieron actualizar. Se conserva la edición publicada.", flush=True)
        # Lets the workflow end in error after publishing the rest.
        if output := os.environ.get("GITHUB_OUTPUT"):
            with open(output, "a", encoding="utf-8") as file:
                file.write("paradas=failure\n")
    if not args.offline:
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
