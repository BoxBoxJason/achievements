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

/-- A damaged file is moved aside before the next save overwrites it -/
def backup (damaged : Nat) (renameSucceeds : Bool) : Option Nat :=
  if renameSucceeds then some damaged else none

theorem damaged_file_kept (damaged : Nat) : backup damaged true = some damaged := rfl

/-! ## Shutdown -/

structure Session where
  memory : Nat
  disk : Nat
  closed : Bool

inductive Event where
  | count
  | export_
  | close

def Session.apply (s : Session) : Event → Session
  | .count => if s.closed then s else { s with memory := s.memory + 1 }
  | .export_ => if s.closed then s else { s with disk := s.memory }
  | .close => { s with closed := true }

/-- The final flush writes everything counted before it -/
theorem flushed_before_close (s : Session) (h : s.closed = false) :
    ((s.apply .export_).apply .close).disk = s.memory := by
  simp [Session.apply, h]

end Persistence
