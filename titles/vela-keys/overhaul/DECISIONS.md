# Decisions

- **No `/refs`.** The folder isn't in the repository, on any branch, or on this machine. Work and reviews compare against the 0.21.0 audit shots and the written bar in AUDIT.md.
- **Branch.** `overhaul/v1` as asked, not the session's default branch.
- **Interiors.** Another agent's unmerged branch (`claude/focused-faraday-b5tvsv`) rewrites `interiors.js` and the rooms. This overhaul leaves those files alone so the two merge.
- **No GPU here.** All rendering runs on SwiftShader. Costs are compared before/after on it; device claims (Mac 60 fps, Chromebook 30 fps) are left to people with the devices.
