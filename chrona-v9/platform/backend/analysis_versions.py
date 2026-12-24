"""Content fingerprints for reproducible saved analyses; no personal inputs."""
from __future__ import annotations

import hashlib
from pathlib import Path


def analysis_versions(root: Path) -> dict:
    def fingerprint(*paths: str) -> str:
        digest = hashlib.sha256()
        for name in paths:
            digest.update(name.encode("utf-8") + b"\0")
            digest.update((root / name).read_bytes())
        return "sha256:" + digest.hexdigest()

    return {
        "references": fingerprint(
            "platform/backend/reference_ranges.json", "platform/backend/ens_reference_aggregates.json",
            "platform/backend/chrona_ranges.py", "platform/backend/ens_ranges.py",
        ),
        "clocks": {
            "phenoage": fingerprint("science/phenoage/phenoage.py", "science/reference/phenoage_accel_reference.json"),
            "chrona": fingerprint(
                "platform/models/chrona_audit_comparator_female.joblib",
                "platform/models/chrona_audit_comparator_male.joblib", "platform/models/demo_reference.json",
            ),
            "chrona_age": fingerprint("chrona_age/modelo/reloj_D1.json", "platform/backend/chrona_age_clock.py"),
        },
        "registry": fingerprint("platform/backend/clock_registry.json", "platform/backend/clock_registry.py", "platform/backend/server.py"),
    }
