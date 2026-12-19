// One-time trusted setup. Secrets are supplied through environment variables;
// they must NEVER be placed in config.js or committed to GitHub.
import { createClient } from '@supabase/supabase-js';
const required=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','VIEWER_PASSWORD','ADMIN_PASSWORD'];
for(const name of required) if(!process.env[name]) throw new Error(`Missing ${name}`);
const client=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
for(const [email,role,password] of [
  ['viewer@makiyan.example','viewer',process.env.VIEWER_PASSWORD],
  ['admin@makiyan.example','admin',process.env.ADMIN_PASSWORD]
]) {
  const {error}=await client.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{club_role:role}});
  if(error) throw new Error(`Could not create ${role}: ${error.message}`);
  console.log(`Created ${role} account.`);
}
