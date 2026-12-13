/-!
# A rename counts once

Models `handleWillRenameEvent` and `isRenameEcho` (`src/listeners/files.ts`),
for watcher events arriving within the 5 s window. VS Code announces a rename
before the watcher reports it.
-/

namespace Files

inductive Change where
  | create
  | delete
  deriving DecidableEq

structure Watch where
  echoes : List (Change × Nat) := []
  counted : Nat := 0

def Watch.willRename (s : Watch) (oldPath newPath : Nat) : Watch :=
  { s with echoes := (.delete, oldPath) :: (.create, newPath) :: s.echoes }

def Watch.event (s : Watch) (e : Change × Nat) : Watch :=
  if e ∈ s.echoes then s else { s with counted := s.counted + 1 }

/-- However often the watcher repeats them, the events of a rename count nothing -/
theorem rename_counts_once (s : Watch) (oldPath newPath : Nat) :
    ∀ events : List (Change × Nat),
      (∀ e ∈ events, e = (.create, newPath) ∨ e = (.delete, oldPath)) →
      events.foldl Watch.event (s.willRename oldPath newPath) = s.willRename oldPath newPath
  | [], _ => rfl
  | e :: rest, h => by
    have known : e ∈ (s.willRename oldPath newPath).echoes := by
      rcases h e List.mem_cons_self with rfl | rfl <;> simp [Watch.willRename]
    have stays : (s.willRename oldPath newPath).event e = s.willRename oldPath newPath := by
      simp [Watch.event, known]
    rw [List.foldl_cons, stays]
    exact rename_counts_once s oldPath newPath rest
      (fun x hx => h x (List.mem_cons_of_mem _ hx))

/-- An event no rename announced is counted -/
theorem other_events_counted (s : Watch) (e : Change × Nat) (h : e ∉ s.echoes) :
    (s.event e).counted = s.counted + 1 := by
  simp [Watch.event, h]

end Files
