/-!
# Entries of a rebase

Models `tallyReflog` and `REBASE_START` (`src/listeners/git.ts`),
`^(?:pull(?: .*?)?|rebase(?: -i)?) \(start\): `. git names the entries of a
pull after its arguments.
-/

namespace Git

/-- Whether `p` occurs anywhere in a message -/
def occurs (p : List Char) : List Char → Bool
  | [] => p.isEmpty
  | c :: rest => p.isPrefixOf (c :: rest) || occurs p rest

private theorem prefix_self (p rest : List Char) : p.isPrefixOf (p ++ rest) = true :=
  List.isPrefixOf_iff_prefix.mpr (List.prefix_append p rest)

private theorem occurs_middle (p after : List Char) :
    ∀ before : List Char, occurs p (before ++ (p ++ after)) = true
  | [] => by
    cases h : p ++ after with
    | nil => simp [occurs, (List.append_eq_nil_iff.mp h).1]
    | cons c rest =>
      show (p.isPrefixOf (c :: rest) || occurs p rest) = true
      rw [← h, prefix_self, Bool.true_or]
  | c :: before => by simp [occurs, occurs_middle p after before]

def rebaseStart (message : List Char) : Bool :=
  ["pull (start): ", "rebase (start): ", "rebase -i (start): "].any
      (fun prefix_ => prefix_.toList.isPrefixOf message) ||
    ("pull ".toList.isPrefixOf message && occurs " (start): ".toList message)

theorem plain_starts_recognized :
    ["pull (start): checkout a", "rebase (start): checkout a",
      "rebase -i (start): checkout a"].all (fun m => rebaseStart m.toList) = true := by
  decide +kernel

/-- The start of a pull is recognized whatever its arguments are -/
theorem every_pull_start_recognized (arguments rest : List Char) :
    rebaseStart ("pull ".toList ++ (arguments ++ (" (start): ".toList ++ rest))) = true := by
  have starts := prefix_self "pull ".toList (arguments ++ (" (start): ".toList ++ rest))
  have found := occurs_middle " (start): ".toList rest ("pull ".toList ++ arguments)
  rw [List.append_assoc] at found
  simp only [rebaseStart, starts, found, Bool.and_true, Bool.or_true]

/-! ## Completion of a rebase -/

inductive Entry where
  | pullStart
  | rebaseStart
  | finish
  /-- Any entry neither starting nor ending a rebase -/
  | other

/-- `(rebases counted, started by a pull)` -/
def step (s : Nat × Bool) : Entry → Nat × Bool
  | .pullStart => (s.1, true)
  | .rebaseStart => (s.1, false)
  | .finish => (if s.2 then s.1 else s.1 + 1, false)
  | .other => s

private theorem others (s : Nat × Bool) :
    ∀ between : List Entry, (∀ e ∈ between, e = .other) → between.foldl step s = s
  | [], _ => rfl
  | e :: rest, h => by
    rw [h e List.mem_cons_self]
    exact others s rest (fun x hx => h x (List.mem_cons_of_mem _ hx))

/-- The completion of a pull's rebase is not counted, even after a conflict -/
theorem pull_completion_not_counted (count : Nat) (between : List Entry)
    (h : ∀ e ∈ between, e = .other) :
    ((Entry.pullStart :: between ++ [Entry.finish]).foldl step (count, false)).1 = count := by
  simp [step, others _ between h]

theorem own_rebase_counted (count : Nat) (between : List Entry)
    (h : ∀ e ∈ between, e = .other) :
    ((Entry.rebaseStart :: between ++ [Entry.finish]).foldl step (count, false)).1 = count + 1 := by
  simp [step, others _ between h]

end Git
