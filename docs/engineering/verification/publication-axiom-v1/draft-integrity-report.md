# Draft Integrity Report — Evidence-Branch Addendum Package

**Date:** 2026-12-29
**Draft Directory:** `artifacts/evidence-addendum-draft/`
**Source Branch / HEAD:** `publication/axiom-v1` @ `e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d`
**Commit 1:** `e3049186536f8f84919fd036194bcf0843b05cb0` (`43` files)
**Commit 2:** `e4e6fbb39e45ebc9202aa6ef432faa13b2ce839d` (`6` files)
**Historical Evidence Commit (Unchanged):** `958a45968299b4e10a6b6c8f2a7596e10a4ac95c`

---

## 1. Phase 5 SHA-256 Discrepancy Resolution

- **File:** `docs/engineering/PHASE_5_EVALUATION_REPORT.md`
- **Authoritative SHA-256 (`publication/axiom-v1`):** `9d0f516a25f85514fd3dc4ca089ff0521db5892d44203c27c32ca8c8ecc9cff7` (`64` hex characters)
  - Working tree: `9d0f516a25f85514fd3dc4ca089ff0521db5892d44203c27c32ca8c8ecc9cff7`
  - Commit 2 blob (`e4e6fbb3…`, blob OID `128206fe2a98f2440e8076e7adb69a7946ba02bf`): `9d0f516a25f85514fd3dc4ca089ff0521db5892d44203c27c32ca8c8ecc9cff7`
  - `artifacts/local-verification/source-sha256.txt`: `9d0f516a25f85514fd3dc4ca089ff0521db5892d44203c27c32ca8c8ecc9cff7`
- **Superseded 63-char typo:** An earlier draft report mis-transcribed a 63-character string missing one `5` (`8514` instead of `85514`); that string matches no file or Git blob.
- **Earlier pre-`PRR-001` blob on `evidence/axiom-project-intelligence` (`958a4596…`):** `d26cd3906651d11d2a6a57ec7d5fafd4368c34be2a71c114f3604f7cbc22b138` (whitespace-normalized historical version, unchanged).

## 2. Source-to-Copy Hash Verification & Environment Provenance

Nine of ten supporting artifacts remain byte-for-byte identical to `artifacts/local-verification/`:

- `verification-report.md`: `d1c2df4ac32c5f2bf30c6cdc5c2deada4bea507c57feb2a8e6006ef49bd5b40e`
- `test-results.log`: `86526984099599b7a137fd66712caef3216e36fc382d6925c46f58389ac451de`
- `typecheck.log`: `86c120e67aa8d62c9bcd05cf46d2fb4bc97076e958af7d4cdfc83073e257b27a`
- `build-1.log`: `9527602b305f1f7262c6e5824dadef5ce79c9add14c4b6650961e09d3968f52a`
- `build-2.log`: `bd82748b213bbfc93f56e297cff146c9dd769f9517a9903a96772f14f57b2a4d`
- `source-sha256.txt`: `74bf1b40b78abd4b3c6a94c0f0200fb8cd8c43513b3d9437d6941d1a82a77503`
- `artifact-sha256.txt`: `697e7376d517706d8aa7be6bedabec926fd9f8438877d382c31ea31b79eeb93c`
- `git-integrity.txt`: `fe6e534460fff37681195c7945b4ad52e6330561d36e2334c87b9d927a43978f`
- `security-scan-summary.txt`: `dff4510abf59ce94c16f9e5ff82efa5b647ae0e97a6f72c38a975ba12f15a58c`

Environment artifact provenance (`environment.txt`):
- **Original unsanitized verification artifact (`artifacts/local-verification/environment.txt`, unchanged):** `599419de8d61d471ba53604bfccfe5c1d3108afe1681b0e048ac161ac84de3a0`
- **Sanitized publication-draft copy (`artifacts/evidence-addendum-draft/environment.txt`):** `52210742790ba6320624179ca6b49b601e65bd7fdcd6c2192274a91c46fb89da`
  - Only change: replaced the local hostname in `uname -a` (line `10`) with `[HOSTNAME REDACTED]`. All other content and formatting preserved.

## 3. Security & Privacy Scan

- **Real credentials / API keys / private keys:** **`0`** matches.
- **Local absolute paths, hostnames, usernames, emails, conversation IDs, private workspace names:** **`0`** matches (`[HOSTNAME REDACTED]` placeholder present in sanitized `environment.txt:10`).

## 4. Draft Status

**`DRAFT READY FOR REVIEW`** — Hash-corrected, privacy-sanitized, and manifest-validated local-only draft package (`13` files flat for `docs/engineering/verification/publication-axiom-v1/`). Awaiting separate authorization before touching `evidence/axiom-project-intelligence`.
