/-!
# Entries of a rebase

Models `REBASE_START` and `classifyReflogMessage` (`src/listeners/git.ts`).
`REBASE_START` is `^(?:pull --rebase|rebase(?: -i)?) \(start\): `.
-/

namespace Git

def rebaseStart (message : List Char) : Bool :=
  ["pull --rebase (start): ", "rebase (start): ", "rebase -i (start): "].any
    (fun prefix_ => prefix_.toList.isPrefixOf message)

/-- The prefixes git writes without pull arguments are recognized -/
theorem plain_starts_recognized :
    ["pull --rebase (start): checkout a", "rebase (start): checkout a",
      "rebase -i (start): checkout a"].all (fun m => rebaseStart m.toList) = true := by
  decide +kernel

end Git
