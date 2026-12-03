"""Size of the per-value caches the rules keep (names, phones, emails, dates). Real files repeat a lot of values
(surnames, office numbers), so a modest cache gives most of the speed-up without holding a whole file in memory."""
import os

CACHE_ENTRIES = int(os.environ.get("IMPORTER_CACHE_ENTRIES", "50000"))
