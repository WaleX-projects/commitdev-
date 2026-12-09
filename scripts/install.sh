#!/usr/bin/env sh
set -eu

BASE_URL="${COMMITDEV_DOWNLOAD_URL:-https://github.com/WaleX-projects/commitdev-/releases/latest/download}"
INSTALL_DIR="${COMMITDEV_INSTALL_DIR:-$HOME/.local/bin}"

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

case "$OS" in
  linux) OS="linux" ;;
  darwin) OS="darwin" ;;
  *) echo "Unsupported OS: $OS" >&2; exit 1 ;;
esac

case "$ARCH" in
  x86_64|amd64) ARCH="x64" ;;
  arm64|aarch64) ARCH="arm64" ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

BIN_NAME="cdv-${OS}-${ARCH}"
ARCHIVE_NAME="${BIN_NAME}.tar.gz"
mkdir -p "$INSTALL_DIR"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

curl -fL --progress-bar --connect-timeout 15 --retry 3 --retry-all-errors \
  "${BASE_URL}/${ARCHIVE_NAME}" -o "${TMP_DIR}/${ARCHIVE_NAME}"

tar -xzf "${TMP_DIR}/${ARCHIVE_NAME}" -C "$TMP_DIR"
chmod +x "${TMP_DIR}/${BIN_NAME}"
mv "${TMP_DIR}/${BIN_NAME}" "${INSTALL_DIR}/cdv"
ln -sf "${INSTALL_DIR}/cdv" "${INSTALL_DIR}/commitdev"

echo "Installed cdv (and commitdev alias) to ${INSTALL_DIR}/cdv"
case ":$PATH:" in
  *":${INSTALL_DIR}:"*) ;;
  *) echo "Add ${INSTALL_DIR} to your PATH to run cdv." ;;
esac