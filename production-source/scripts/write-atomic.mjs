import {writeFile,rename,unlink} from "node:fs/promises";
import {randomUUID} from "node:crypto";

// Publish a complete file only after its private same-directory write
// completes. Concurrent readers see either complete version, never a prefix.
export async function writeAtomic(destination,content) {
  const temporary=destination+"."+randomUUID()+".tmp";
  try {
    await writeFile(temporary,content,{flag:"wx"});
    await rename(temporary,destination);
  } finally {
    await unlink(temporary).catch(error=>{if(error.code!=="ENOENT")throw error;});
  }
}
