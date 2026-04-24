#!/bin/bash
set -e

cd "$(dirname "$0")"

echo "Creating virtual environment in venv..."
python3 -m venv venv

echo "Activating venv and installing requirements..."
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

echo "Venv setup complete."
