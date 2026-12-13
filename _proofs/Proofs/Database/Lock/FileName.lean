/-!
# The lock file name fits in a directory entry

Models `getLockFilePath`, `writeMarkerFile` and `moveAsideIfExpected`
(`src/database/lock.ts`). Filesystems limit a name to 255 bytes.
-/

namespace Lock

/-- Length of the unpadded base64url encoding of `n` bytes -/
def base64Length (n : Nat) : Nat := (4 * n + 2) / 3

/-- `sha256-` + 64 hex characters -/
def hashedLength : Nat := 71

def idLength (n : Nat) : Nat := if n ≤ 153 then base64Length n else hashedLength

/-- `achievements-db-` + id + `.lock` -/
def markerNameLength (n : Nat) : Nat := 16 + idLength n + 5

/-- The temporary markers add `.` + 24 hex characters + `.tmp` or `.old` -/
def longestNameLength (n : Nat) : Nat := markerNameLength n + 29

/-- Every database path can be locked -/
theorem every_path_lockable (n : Nat) : longestNameLength n ≤ 255 := by
  unfold longestNameLength markerNameLength idLength base64Length hashedLength
  split <;> omega

/-- Paths earlier versions could lock keep their marker name -/
theorem short_paths_unchanged (n : Nat) (h : n ≤ 153) :
    markerNameLength n = 16 + base64Length n + 5 := by
  simp [markerNameLength, idLength, h]

end Lock
