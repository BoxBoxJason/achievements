/-!
# The read-only warning

Models `activate` (`src/extension.ts`).
-/

namespace Activation

/-- `hasWriteAccess` stays false when the extension is disabled -/
def writeAccess (enabled lockedElsewhere : Bool) : Bool := enabled && !lockedElsewhere

/-- `showReadOnlyUI`, which blames another instance -/
def warns (enabled lockedElsewhere : Bool) : Bool := !writeAccess enabled lockedElsewhere

/-- When enabled, the warning means the lock is held elsewhere -/
theorem warns_iff_locked_when_enabled (locked : Bool) : warns true locked = locked := by
  cases locked <;> rfl

end Activation
