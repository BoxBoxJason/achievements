/-!
# Ignore settings

Models `watchIgnoreSettings` (`src/listeners/files.ts`), registered by
`activateListeners` whichever listeners are enabled.
-/

namespace Files

/-- Cached setting after it changes to `value`; the watcher does not depend on
any listener being enabled -/
def reload (_filesListener : Bool) (_cached value : Nat) : Nat := value

theorem always_applied (filesListener : Bool) (cached value : Nat) :
    reload filesListener cached value = value := rfl

end Files
