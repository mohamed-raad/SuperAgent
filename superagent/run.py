#!/usr/bin/env python3
"""Runner script — use this to run SuperAgent from the source directory."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from superagent.main import main
main()
