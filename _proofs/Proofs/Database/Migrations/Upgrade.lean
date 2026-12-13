/-!
# Upgrading the schema

Models `applyMigration(db, -1)` (`src/database/model/migrations.ts`).
-/

namespace Migrations

/-- Versions whose `up` runs, from the stored version -/
def pending (latest version : Nat) : List Nat :=
  (List.range (latest - version)).map (· + version + 1)

/-- The stored version afterwards: a newer database is left as it is -/
def upgraded (latest version : Nat) : Nat := max version latest

theorem upgrade_reaches_latest (latest version : Nat) : latest ≤ upgraded latest version :=
  Nat.le_max_right _ _

/-- A second activation runs no migration -/
theorem upgrade_idempotent (latest version : Nat) :
    pending latest (upgraded latest version) = [] := by
  have : latest - upgraded latest version = 0 := by unfold upgraded; omega
  simp [pending, this]

/-- Only versions above the stored one run, never twice -/
theorem pending_are_new (latest version : Nat) :
    ∀ v ∈ pending latest version, version < v ∧ v ≤ latest := by
  intro v hv
  simp [pending] at hv
  obtain ⟨k, hk, rfl⟩ := hv
  omega

end Migrations
