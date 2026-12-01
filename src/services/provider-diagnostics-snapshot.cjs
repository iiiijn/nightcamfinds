"use strict";
function cloneDiagnostic(value){return value===null||value===undefined?null:structuredClone(value);}
function createProviderDiagnosticsSnapshot({refreshId,refreshedAt,bongaRawFieldSchema=null,providerIngestion={}}={}){
 const id=String(refreshId||"").trim(),timestamp=String(refreshedAt||"").trim();
 if(!id)throw new TypeError("A provider diagnostics refresh ID is required");
 if(!timestamp||!Number.isFinite(Date.parse(timestamp)))throw new TypeError("A valid provider diagnostics refresh timestamp is required");
 const ingestion=providerIngestion&&typeof providerIngestion==="object"?providerIngestion:{};
 return {refreshId:id,refreshedAt:new Date(timestamp).toISOString(),bongaRawFieldSchema:cloneDiagnostic(bongaRawFieldSchema),providerIngestion:{chaturbateRegions:Array.isArray(ingestion.chaturbateRegions)?cloneDiagnostic(ingestion.chaturbateRegions):[],bongacams:cloneDiagnostic(ingestion.bongacams)}};
}
module.exports={createProviderDiagnosticsSnapshot};
