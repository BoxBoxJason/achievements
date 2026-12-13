/-!
# Ignore settings

Models `shouldIgnoreUri` (`src/listeners/files.ts`): the cached lists are
reloaded on a configuration change only by the files listener.
-/

namespace Files

/-- Cached setting after it changes to `value` -/
def reload (filesListener : Bool) (cached value : Nat) : Nat :=
  if filesListener then value else cached

theorem applied_with_files_listener (cached value : Nat) : reload true cached value = value := rfl

end Files
