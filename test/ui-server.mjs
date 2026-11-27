import { openDatabase } from '../server/db.mjs';
import { seed } from '../server/seed.mjs';
import { application } from '../server/http.mjs';
import { createProviders } from '../server/providers.mjs';
import { reputationRoutes } from '../server/reputation.mjs';
const db=await openDatabase();
await seed(db,{demo:true});
const server=application(db,{demo:true,extensions:[createProviders(db).routes,reputationRoutes()]});
server.listen(4191,'127.0.0.1');

