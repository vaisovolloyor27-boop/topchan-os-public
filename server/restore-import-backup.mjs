import { dirname } from 'node:path';
import { backupKey,readImportBackup } from './bnovo-backup.mjs';

const [source,destination]=process.argv.slice(2);
if(!source||!destination){
  console.error('Usage: node server/restore-import-backup.mjs backup.tcbackup new-output-file');
  process.exitCode=2;
} else {
  try {
    const key=await backupKey(dirname(source),process.env.TOPCHAN_IMPORT_BACKUP_KEY);
    console.log(await readImportBackup(source,key,destination));
  } catch {
    console.error('Could not validate or extract backup. Verify the key, input file and destination.');
    process.exitCode=1;
  }
}
