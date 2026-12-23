#!/bin/sh
set -eu
cd "$(dirname "$0")"
cargo build --locked --release --target wasm32-unknown-unknown
install -m 644 target/wasm32-unknown-unknown/release/vela_arsa.wasm ../../lowtide/vendor/arsa/vela_arsa.wasm
