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
`rename` is asynchronous, so the 5 s bound is an assumption. -/
theorem rename_before_stale {lockTime check rename : Nat}
    (fresh : check - lockTime ≤ 10000) (prompt : rename - check ≤ 5000) :
    ¬ rename - lockTime > 15000 := by omega

/-! ## Takeover of a stale marker (`acquireLock`) -/

/-- Marker content: the abandoned one, or the fresh one of instance `i` -/
inductive Marker where
  | stale
  | fresh (i : Nat)
  deriving DecidableEq

structure Instance where
  /-- Next step, 5 once finished -/
  pc : Nat := 0
  seen : Option Marker := none
  aside : Option Marker := none
  acquired : Bool := false
  deriving DecidableEq

structure World where
  file : Option Marker
  instances : List Instance
  deriving DecidableEq

/-- One syscall of instance `i`: create, read, move aside, compare and restore, create -/
def step (w : World) (i : Nat) : World :=
  match w.instances[i]? with
  | none => w
  | some s =>
    let put (file : Option Marker) (s : Instance) : World :=
      { file, instances := w.instances.set i s }
    let create (next : Nat) : World :=
      match w.file with
      | none => put (some (.fresh i)) { s with pc := 5, acquired := true }
      | some _ => put w.file { s with pc := next }
    match s.pc with
    | 0 => create 1
    | 1 => match w.file with
      | some (.fresh _) => put w.file { s with pc := 5 }
      | m => put w.file { s with pc := 2, seen := m }
    | 2 => put none { s with pc := if w.file.isSome then 3 else 4, aside := w.file }
    | 3 =>
      if s.aside = s.seen then put w.file { s with pc := 4, aside := none }
      else put (w.file <|> s.aside) { s with pc := 5, aside := none }
    | 4 => create 5
    | _ => w

def run (w : World) (schedule : List Nat) : World := schedule.foldl step w

def abandoned (n : Nat) : World := ⟨some .stale, List.replicate n {}⟩

/-- Every instance that believes it acquired the lock still has its marker -/
def Kept (w : World) : Bool :=
  (List.range w.instances.length).all fun i =>
    !(w.instances[i]?.any Instance.acquired) || w.file == some (.fresh i)

/-- Every interleaving of two instances with `a` and `b` steps left -/
def schedules : Nat → Nat → Nat → List (List Nat)
  | 0, _, _ => [[]]
  | fuel + 1, a, b =>
    (if 0 < a then (schedules fuel (a - 1) b).map (0 :: ·) else []) ++
      (if 0 < b then (schedules fuel a (b - 1)).map (1 :: ·) else [])

/-- The 252 ways to interleave two acquisitions of five steps -/
theorem schedules_complete : (schedules 10 5 5).length = 252 := by decide +kernel

/-- Two instances taking over the same abandoned lock: the winner keeps it, in
every interleaving -/
theorem two_contenders_safe :
    (schedules 10 5 5).all (fun s => Kept (run (abandoned 2) s)) = true := by
  decide +kernel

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
