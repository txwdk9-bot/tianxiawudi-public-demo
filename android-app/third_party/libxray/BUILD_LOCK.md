# libXray Android build lock

This file records the exact inputs used to build
`app/libs/libXray-arm64.aar`. Runtime downloads are not allowed.

- Build date: 2026-07-29
- ABI: `arm64-v8a`
- Minimum Android API: 21
- libXray repository: `https://github.com/XTLS/libXray`
- libXray commit: `80263da83e96b2972455b0a94b13ee1a10e51391`
- Xray-core module:
  `v1.260327.1-0.20260728075948-5ca6f4b7d4dc`
- Xray-core source commit: `5ca6f4b7d4dc`
- Go: `go1.26.3 darwin/arm64`
- Go archive SHA-256:
  `875cf54a15311eee2c99b9dd67c68c4a49351d489ab622bf2cfd28c8f2078d3c`
- gomobile module:
  `golang.org/x/mobile@v0.0.0-20260709172247-6129f5bee9d5`
- Android NDK: `28.2.13676358` (`r28c`)
- AAR SHA-256:
  `d32301572722b48d82600c06632727ff16bbac98ee13263846747720f840e4a4`

The upstream build command was `python3 build/main.py android`, with the
following reproducibility changes in the isolated source checkout:

1. `golang.org/x/mobile` was pinned to the version above instead of resolving
   `@latest`.
2. gomobile target was restricted to `android/arm64`.
3. `GOTOOLCHAIN=local` was set, and Go module/cache paths were isolated.

The resulting AAR contains only `jni/arm64-v8a/libgojni.so`. Keep the AAR,
this lock file, `go.mod`, `go.sum`, the libXray MIT license and the Xray-core
MPL-2.0 license together.

Corresponding source:

- libXray:
  `https://github.com/XTLS/libXray/tree/80263da83e96b2972455b0a94b13ee1a10e51391`
- Xray-core:
  `https://github.com/XTLS/Xray-core/tree/5ca6f4b7d4dc`

Before public distribution, generate and review a complete dependency SBOM and
third-party notice from the locked `go.mod`/`go.sum`.
