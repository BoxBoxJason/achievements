/-!
# Single writer

Models `src/database/lock.ts`. The marker is one file; instances are numbered
and the number stands for the unique token. Each step is one atomic syscall.
-/

namespace Lock

/-- `holdsLock`: the marker carries our token -/
def Holds (marker : Option Nat) (i : Nat) : Prop := marker = some i

/-- At any instant at most one instance passes `holdsLock` -/
theorem holds_exclusive {marker : Option Nat} {i j : Nat}
    (hi : Holds marker i) (hj : Holds marker j) : i = j :=
  Option.some.inj (hi.symm.trans hj)

/-- The marker passed the check no older than 10 s and the rename ran within
5 s of the check: the marker was not stale (15 s) when the database changed.
`renameSync` follows the check with no await, so the 5 s bound only fails if
the process is suspended, or the syscall itself stalls, for that long. -/
theorem rename_before_stale {lockTime check rename : Nat}
    (fresh : check - lockTime ≤ 10000) (prompt : rename - check ≤ 5000) :
    ¬ rename - lockTime > 15000 := by omega

/-! ## Takeover of a stale marker (`acquireLock`, `removeMarkerIfExpected`)

Any number of instances, any interleaving of their syscalls, starting from an
abandoned marker. Assumes a claim holder is not paused for 15 s, after which
its claim is stepped over. -/

inductive Marker where
  | stale
  | fresh (i : Nat)
  deriving DecidableEq

structure World where
  file : Option Marker
  claim : Option Nat
  /-- 0 create, 1 read, 2 claim, 3 read again, 4 unlink, 5 release, 6 create, 7 done -/
  pc : Nat → Nat
  acquired : Nat → Bool

def set {α : Type} (f : Nat → α) (i : Nat) (v : α) : Nat → α := fun j => if j = i then v else f j

def create (w : World) (i next : Nat) : World :=
  match w.file with
  | none => { w with file := some (.fresh i), pc := set w.pc i 7, acquired := set w.acquired i true }
  | some _ => { w with pc := set w.pc i next }

/-- One syscall of instance `i` -/
def step (w : World) (i : Nat) : World :=
  match w.pc i with
  | 0 => create w i 1
  | 1 => match w.file with
    | some .stale => { w with pc := set w.pc i 2 }
    | none => { w with pc := set w.pc i 6 }
    | some (.fresh _) => { w with pc := set w.pc i 7 }
  | 2 => match w.claim with
    | none => { w with claim := some i, pc := set w.pc i 3 }
    | some _ => { w with pc := set w.pc i 7 }
  | 3 => if w.file = some .stale then { w with pc := set w.pc i 4 }
         else { w with pc := set w.pc i 5 }
  | 4 => { w with file := none, pc := set w.pc i 5 }
  | 5 => { w with claim := none, pc := set w.pc i 6 }
  | 6 => create w i 7
  | _ => w

def abandoned : World := ⟨some .stale, none, fun _ => 0, fun _ => false⟩

structure Invariant (w : World) : Prop where
  kept : ∀ i, w.acquired i = true → w.file = some (.fresh i)
  claimed : ∀ i, w.pc i = 3 ∨ w.pc i = 4 ∨ w.pc i = 5 → w.claim = some i
  verified : ∀ i, w.pc i = 4 → w.file = some .stale

private theorem create_invariant {w : World} (h : Invariant w) (i next : Nat)
    (hn : next = 1 ∨ next = 7) : Invariant (create w i next) := by
  unfold create
  split
  · rename_i hf
    have nobody : ∀ j, w.acquired j = false := fun j => by
      cases ha : w.acquired j
      · rfl
      · have := h.kept j ha; simp [hf] at this
    refine ⟨fun j hj => ?_, fun j hj => ?_, fun j hj => ?_⟩
    · by_cases e : j = i
      · simp [e]
      · simp [set, e, nobody] at hj
    · by_cases e : j = i
      · simp [set, e] at hj
      · exact h.claimed j (by simpa [set, e] using hj)
    · by_cases e : j = i
      · simp [set, e] at hj
      · have := h.verified j (by simpa [set, e] using hj); simp [hf] at this
  · refine ⟨h.kept, fun j hj => ?_, fun j hj => ?_⟩
    · by_cases e : j = i
      · rcases hn with rfl | rfl <;> simp [set, e] at hj
      · exact h.claimed j (by simpa [set, e] using hj)
    · by_cases e : j = i
      · rcases hn with rfl | rfl <;> simp [set, e] at hj
      · exact h.verified j (by simpa [set, e] using hj)

/-- A step that only moves `i` to a place needing nothing -/
private theorem move_invariant {w : World} (h : Invariant w) (i next : Nat)
    (hn : next = 2 ∨ next = 6 ∨ next = 7) : Invariant { w with pc := set w.pc i next } := by
  refine ⟨h.kept, fun j hj => ?_, fun j hj => ?_⟩
  · by_cases e : j = i
    · rcases hn with rfl | rfl | rfl <;> simp [set, e] at hj
    · exact h.claimed j (by simpa [set, e] using hj)
  · by_cases e : j = i
    · rcases hn with rfl | rfl | rfl <;> simp [set, e] at hj
    · exact h.verified j (by simpa [set, e] using hj)

theorem step_invariant {w : World} (h : Invariant w) (i : Nat) : Invariant (step w i) := by
  unfold step
  split
  · exact create_invariant h i 1 (.inl rfl)
  · split
    · exact move_invariant h i 2 (.inl rfl)
    · exact move_invariant h i 6 (.inr (.inl rfl))
    · exact move_invariant h i 7 (.inr (.inr rfl))
  · split
    · rename_i hc
      have free : ∀ j, ¬ (w.pc j = 3 ∨ w.pc j = 4 ∨ w.pc j = 5) := fun j hj => by
        have := h.claimed j hj; simp [hc] at this
      refine ⟨h.kept, fun j hj => ?_, fun j hj => ?_⟩
      · by_cases e : j = i
        · simp [e]
        · exact absurd (by simpa [set, e] using hj) (free j)
      · by_cases e : j = i
        · simp [set, e] at hj
        · exact h.verified j (by simpa [set, e] using hj)
    · exact move_invariant h i 7 (.inr (.inr rfl))
  · rename_i hp
    have mine := h.claimed i (.inl hp)
    split
    · rename_i hf
      refine ⟨h.kept, fun j hj => ?_, fun j hj => ?_⟩
      · by_cases e : j = i
        · simpa [e] using mine
        · exact h.claimed j (by simpa [set, e] using hj)
      · by_cases e : j = i
        · exact hf
        · exact h.verified j (by simpa [set, e] using hj)
    · refine ⟨h.kept, fun j hj => ?_, fun j hj => ?_⟩
      · by_cases e : j = i
        · simpa [e] using mine
        · exact h.claimed j (by simpa [set, e] using hj)
      · by_cases e : j = i
        · simp [set, e] at hj
        · exact h.verified j (by simpa [set, e] using hj)
  · rename_i hp
    have mine := h.claimed i (.inr (.inl hp))
    have old := h.verified i hp
    refine ⟨fun j hj => ?_, fun j hj => ?_, fun j hj => ?_⟩
    · have := h.kept j hj; simp [old] at this
    · by_cases e : j = i
      · simpa [e] using mine
      · exact h.claimed j (by simpa [set, e] using hj)
    · by_cases e : j = i
      · simp [set, e] at hj
      · have other := h.claimed j (.inr (.inl (by simpa [set, e] using hj)))
        rw [mine] at other
        exact absurd (Option.some.inj other).symm e
  · rename_i hp
    have mine := h.claimed i (.inr (.inr hp))
    have only : ∀ j, j ≠ i → ¬ (w.pc j = 3 ∨ w.pc j = 4 ∨ w.pc j = 5) := fun j e hj => by
      have other := h.claimed j hj
      rw [mine] at other
      exact e (Option.some.inj other).symm
    refine ⟨h.kept, fun j hj => ?_, fun j hj => ?_⟩
    · by_cases e : j = i
      · simp [set, e] at hj
      · exact absurd (by simpa [set, e] using hj) (only j e)
    · by_cases e : j = i
      · simp [set, e] at hj
      · exact h.verified j (by simpa [set, e] using hj)
  · exact create_invariant h i 7 (.inr rfl)
  · exact h

/-- Every instance that returned "acquired" still has its marker, for any
number of instances and any interleaving -/
theorem winner_keeps_lock (schedule : List Nat) :
    ∀ i, (schedule.foldl step abandoned).acquired i = true →
      (schedule.foldl step abandoned).file = some (.fresh i) := by
  have run : ∀ (l : List Nat) (w : World), Invariant w → Invariant (l.foldl step w) := by
    intro l
    induction l with
    | nil => exact fun _ h => h
    | cons i rest ih => exact fun w h => ih _ (step_invariant h i)
  have start : Invariant abandoned :=
    ⟨fun i h => by simp [abandoned] at h, fun i h => by simp [abandoned] at h,
      fun i h => by simp [abandoned] at h⟩
  exact (run schedule abandoned start).kept

/-! ## Instances sharing a database -/

inductive LockPath where
  | beside (dbPath : Nat)
  | temp (tmpdir dbPath : Nat)

/-- The markers an instance must create: `lockPaths` -/
def lockPaths (tmpdir dbPath : Nat) : List LockPath := [.beside dbPath, .temp tmpdir dbPath]

/-- Every instance writing a database contends for the same marker, whatever
its temp directory -/
theorem same_database_contend (first second dbPath : Nat) :
    ∃ p, p ∈ lockPaths first dbPath ∧ p ∈ lockPaths second dbPath :=
  ⟨.beside dbPath, by simp [lockPaths], by simp [lockPaths]⟩

/-- `isStale` for a readable marker -/
def stale (samePidSpace alive : Bool) (age : Nat) : Bool :=
  age > 15000 || (samePidSpace && !alive)

/-- A recently refreshed writer in another container or host is never taken
over, though its pid does not exist here -/
theorem remote_writer_kept (alive : Bool) (age : Nat) (h : age ≤ 15000) :
    stale false alive age = false := by
  have : ¬ age > 15000 := by omega
  simp [stale, this]

end Lock
