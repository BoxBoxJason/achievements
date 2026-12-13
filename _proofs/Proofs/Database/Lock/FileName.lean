/-!
# The lock file name must fit in a directory entry

Models `getLockFilePath`, `writeMarkerFile` and `moveAsideIfExpected`
(`src/database/lock.ts`). The name embeds `base64url(dbPath)`; filesystems
limit a name to 255 bytes.
-/

namespace Lock

/-- Length of the unpadded base64url encoding of `n` bytes -/
def base64Length (n : Nat) : Nat := (4 * n + 2) / 3

/-- `achievements-db-` + encoded path + `.lock` -/
def markerNameLength (n : Nat) : Nat := 16 + base64Length n + 5

/-- The temporary marker adds `.` + 24 hex characters + `.tmp` -/
def tempNameLength (n : Nat) : Nat := markerNameLength n + 29

/-- The lock can be created exactly for database paths of at most 153 bytes -/
theorem temp_name_fits_iff (n : Nat) : tempNameLength n ≤ 255 ↔ n ≤ 153 := by
  unfold tempNameLength markerNameLength base64Length
  omega

end Lock
