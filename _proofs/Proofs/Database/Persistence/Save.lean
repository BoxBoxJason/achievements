/-!
# Saving

Models `writeDatabaseFile`, `quarantineDatabase` and `deactivate`
(`src/database/model/model.ts`).
-/

namespace Persistence

inductive Image where
  | old
  | new
  | partialWrite
  deriving DecidableEq

structure Disk where
  database : Image
  temp : Option Image

/-- Write the temporary file, flush it, rename it over the database -/
inductive Step where
  | openTemp
  | write
  | finish
  | rename

def apply (d : Disk) : Step → Disk
  | .openTemp => { d with temp := some .partialWrite }
  | .write => { d with temp := some .partialWrite }
  | .finish => { d with temp := some .new }
  | .rename => match d.temp with
    | some image => ⟨image, none⟩
    | none => d

def save : List Step := [.openTemp, .write, .finish, .rename]

/-- A crash after any step leaves the previous database or the new one -/
theorem save_crash_atomic (crash : Nat) :
    let d := (save.take crash).foldl apply ⟨.old, none⟩
    d.database = .old ∨ d.database = .new := by
  match crash with
  | 0 | 1 | 2 | 3 => decide
  | n + 4 => simp [save, apply]

/-- `(database, backup)` after activating on a damaged file: it is moved aside
and replaced, or activation fails and nothing is written -/
def activate (damaged fresh : Nat) (renameSucceeds : Bool) : Nat × Option Nat :=
  if renameSucceeds then (fresh, some damaged) else (damaged, none)

theorem damaged_file_always_kept (damaged fresh : Nat) (renameSucceeds : Bool) :
    (activate damaged fresh renameSucceeds).1 = damaged ∨
      (activate damaged fresh renameSucceeds).2 = some damaged := by
  cases renameSucceeds <;> simp [activate]

/-! ## Shutdown -/

/-- The loop of `deactivate`: `arrivals` is what each save let in while it
awaited I/O. Returns `(memory, disk)` at `close()`. -/
def drain (memory : Nat) : List Nat → Nat × Nat
  | [] => (memory, memory)
  | 0 :: _ => (memory, memory)
  | (n + 1) :: rest => drain (memory + (n + 1)) rest

/-- Everything counted before the database closes is on disk -/
theorem every_count_persisted (memory : Nat) (arrivals : List Nat) :
    (drain memory arrivals).2 = (drain memory arrivals).1 ∧
      memory ≤ (drain memory arrivals).2 := by
  induction arrivals generalizing memory with
  | nil => simp [drain]
  | cons n rest ih =>
    cases n with
    | zero => simp [drain]
    | succ n =>
      have h := ih (memory + (n + 1))
      simp only [drain]
      omega

end Persistence
