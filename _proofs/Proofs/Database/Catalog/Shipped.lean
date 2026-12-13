import Proofs.Database.Catalog.Data
import Proofs.Database.Catalog.Thresholds

/-!
# Invariants of the shipped catalog

Models `catalog.build` and `db_init` (`src/database/model/`). `Data.lean` is
generated from the TypeScript templates.
-/

namespace Catalog

/-- `Shape.eval` returns what the TypeScript functions return -/
theorem shapes_match_source :
    templates.all (fun t => (List.range t.tiers).map (fun i => t.shape.eval (t.minTier + i))
      == t.values) = true := by
  decide +kernel

theorem multipliers_positive : templates.all (fun t => 0 < t.multiplier) = true := by
  decide +kernel

/-- Values stay exact as JavaScript numbers -/
theorem thresholds_are_safe_integers :
    templates.all (fun t => t.values.all (fun v => v * t.multiplier < 2 ^ 53)) = true := by
  decide +kernel

theorem stems_unique : (templates.map Template.stem).Nodup := by
  decide +kernel

/-- Every criterion names a progression that exists -/
theorem progressions_exist : templates.all (fun t => t.progression < progressionCount) = true := by
  decide +kernel

/-- No achievement depends on a progression deleted at startup -/
theorem no_obsolete_criteria :
    templates.all (fun t => !obsolete.contains t.progression) = true := by
  decide +kernel

theorem icons_exist : templates.all (fun t => t.icon < iconCount) = true := by
  decide +kernel

/-- Every per-language achievement has a file extension that feeds it -/
theorem languages_have_extensions : languageHasExtension.all id = true := by
  decide +kernel

/-- The status bar reads at most 1000 achievable achievements, one per chain -/
theorem chains_within_menu_limit : templates.length ≤ 1000 := by
  decide +kernel

private theorem split_last_space :
    ∀ (s₁ s₂ d₁ d₂ : List Nat), 32 ∉ d₁ → 32 ∉ d₂ →
      s₁ ++ 32 :: d₁ = s₂ ++ 32 :: d₂ → s₁ = s₂ ∧ d₁ = d₂
  | [], [], _, _, _, _, h => by simp_all
  | [], _ :: _, _, _, h1, _, h => by
    simp at h; obtain ⟨_, h⟩ := h; subst h; simp at h1
  | _ :: _, [], _, _, _, h2, h => by
    simp at h; obtain ⟨_, h⟩ := h; subst h; simp at h2
  | a :: s₁, b :: s₂, d₁, d₂, h1, h2, h => by
    simp at h
    have ⟨hs, hd⟩ := split_last_space s₁ s₂ d₁ d₂ h1 h2 h.2
    exact ⟨by rw [h.1, hs], hd⟩

/-- Titles (`stem ++ " " ++ digits`) are unique across and within templates:
unlock rows are keyed by title. -/
theorem title_injective {s₁ s₂ d₁ d₂ : List Nat} (h1 : 32 ∉ d₁) (h2 : 32 ∉ d₂)
    (h : s₁ ++ 32 :: d₁ = s₂ ++ 32 :: d₂) : s₁ = s₂ ∧ d₁ = d₂ :=
  split_last_space s₁ s₂ d₁ d₂ h1 h2 h

end Catalog
