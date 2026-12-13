/-!
# Reading the HEAD reflog

Models `tallyReflog` and `inspectReflog` (`src/listeners/git.ts`).
-/

namespace Git

variable {Message : Type}

/-- The fold of `tallyReflog`: `count` says what an entry adds given whether a
rebase is running, `next` whether one runs afterwards -/
def tally (count : Bool → Message → Nat) (next : Bool → Message → Bool) :
    Bool → List Message → Nat × Bool
  | inRebase, [] => (0, inRebase)
  | inRebase, m :: rest =>
    let r := tally count next (next inRebase m) rest
    (count inRebase m + r.1, r.2)

/-- Counts do not depend on how debouncing batches the entries -/
theorem tally_append (count : Bool → Message → Nat) (next : Bool → Message → Bool) :
    ∀ (a b : List Message) (r : Bool),
      tally count next r (a ++ b) =
        ((tally count next r a).1 + (tally count next (tally count next r a).2 b).1,
          (tally count next (tally count next r a).2 b).2)
  | [], b, r => by simp [tally]
  | m :: a, b, r => by
    simp [tally, tally_append count next a b, Nat.add_assoc]

/-- Offset reading of an append-only log: `lines` are the complete lines -/
def unread (offset : Nat) (lines : List Message) : List Message × Nat :=
  (lines.drop offset, lines.length)

/-- Two inspections read exactly what was appended since the baseline, once -/
theorem read_exactly_once (base first second : List Message) :
    let a := unread base.length (base ++ first)
    let b := unread a.2 (base ++ first ++ second)
    a.1 ++ b.1 = first ++ second := by
  simp only [unread]
  rw [List.drop_left, List.drop_left]

end Git
