/-!
# Unlocking

Models `Progression.achieveCompletedAchievements` and `awardAchievement`.
The pass runs without yielding to another event handler (see the README
assumptions), so it is one step.
-/

namespace Unlock

structure State where
  unlocked : List Nat
  exp : Nat

/-- Ids the pass unlocks: the met ones not unlocked yet, once each -/
def fresh (unlocked met : List Nat) : List Nat :=
  (met.filter (fun a => !unlocked.contains a)).eraseDups

def pass (worth : Nat → Nat) (s : State) (met : List Nat) : State :=
  { unlocked := s.unlocked ++ fresh s.unlocked met
    exp := s.exp + ((fresh s.unlocked met).map worth).sum }

/-- An unlocked achievement is never unlocked again -/
theorem never_twice (unlocked met : List Nat) : ∀ a ∈ fresh unlocked met, a ∉ unlocked := by
  intro a ha
  rw [fresh, List.mem_eraseDups, List.mem_filter] at ha
  simpa using ha.2

/-- `expCount` stays the sum of the unlocked achievements' worth -/
theorem exp_ledger (worth : Nat → Nat) (s : State) (met : List Nat)
    (h : s.exp = (s.unlocked.map worth).sum) :
    (pass worth s met).exp = ((pass worth s met).unlocked.map worth).sum := by
  simp [pass, h]

end Unlock
