# VEIL integration changes

Upstream: https://github.com/ffunch/vrm-avatar-maker
Commit: 1435345c66da752e0e7a3b6cbae2c09bb1766c98

- Self-hosted complete web editor and bundled assets.
- Changed editor title and added visible attribution.
- Set the age slider minimum for the adult game; upstream generic model validation remains separate.
- The host validates exact postMessage origin/source/version and all uploaded GLB bytes.
- Upstream assets and third-party library licences are preserved.
- No external CDN or account is required for the creator.
- Made editor/fixer links and favicon paths work under the /avatar-studio/ mount.
