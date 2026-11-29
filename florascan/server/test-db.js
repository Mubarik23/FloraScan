import { MongoClient } from "mongodb";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Read MONGODB_URI from .dev.vars or .env
function getMongoUri() {
  const devVarsPath = path.join(__dirname, ".dev.vars");
  const envPath = path.join(__dirname, ".env");
  
  for (const filePath of [devVarsPath, envPath]) {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf-8");
      const match = content.match(/MONGODB_URI=(.+)/);
      if (match && match[1]) {
        return match[1].trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  return null;
}

const uri = getMongoUri();

console.log("=========================================");
console.log("       FloraScan MongoDB Connection Test  ");
console.log("=========================================\n");

if (!uri || uri.includes("USER:PASS")) {
  console.error("❌ ERROR: You have not put your real MongoDB URI yet!");
  console.log("👉 Please open florascan/server/.dev.vars and replace USER and PASS with your MongoDB credentials.");
  process.exit(1);
}

console.log(`Connecting to: ${uri.replace(/\/\/.*@/, "//<credentials-hidden>@")} ...`);

const client = new MongoClient(uri);

async function testConnection() {
  try {
    await client.connect();
    console.log("✅ SUCCESS: Connected to MongoDB successfully!");
    
    const db = client.db();
    console.log(`📂 Database Name: ${db.databaseName}`);
    
    const collections = await db.listCollections().toArray();
    console.log(`📊 Existing Collections (${collections.length}):`);
    if (collections.length === 0) {
      console.log("   (No collections yet. They will be created automatically on first signup/save)");
    } else {
      collections.forEach(c => console.log(`   - ${c.name}`));
    }
    
    console.log("\n🚀 Your backend database is ready to store data!");
  } catch (err) {
    console.error("\n❌ CONNECTION FAILED:", err.message);
    if (err.message.includes("bad auth") || err.message.includes("Authentication failed")) {
      console.log("👉 Fix: Check your MongoDB username and password in .dev.vars.");
    } else if (err.message.includes("whitelist") || err.message.includes("IP")) {
      console.log("👉 Fix: In MongoDB Atlas -> Network Access, add IP Address: 0.0.0.0/0 (Allow from anywhere).");
    }
  } finally {
    await client.close();
  }
}

testConnection();
