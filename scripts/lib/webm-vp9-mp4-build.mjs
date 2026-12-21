import assert from "node:assert/strict";
import {createHash} from "node:crypto";

const sha=data=>createHash("sha256").update(data).digest("hex");
export const movParent="d7aa80a99efecf757100dbd6d9d7adb84d263cbeed0603873206975405907068";
export const maxSamples=65536;

// Normal seekable MP4: retain roll groups and the final exact edit.
// Reserve once per track instead of reallocating as the input grows.
export function fixedMp4Table(bytes) {
  assert.equal(sha(bytes),movParent);
  const text=bytes.toString();
  const before="unsigned new_capacity = trk->entry + MOV_INDEX_CLUSTER_SIZE;";
  const after="if (trk->entry >= "+maxSamples+") { ret = AVERROR(ENOBUFS); goto err; }\n"+
    "        unsigned new_capacity = "+maxSamples+";";
  assert.equal(text.split(before).length,2);
  const result=text.replace(before,after);
  assert.equal(result.replace(after,before),text);
  return result;
}

export function webmMp4Source(master,specialist) {
  assert.equal(sha(master),"ae501a2e7b435b246a1056959ae93b7e573f1548b1729171eec5b215e0683068");
  const end="static int supported_audio_artwork_codec(";
  const at=master.indexOf(end);
  assert.ok(at>master.indexOf("static int64_t output_seek(") && at>0);
  assert.match(specialist,new RegExp("#define MAX_PACKETS_PER_TRACK "+maxSamples+"\\n"));
  return master.slice(0,at)+specialist;
}

export function checkWebmMp4Components(config) {
  const enabled=[...config.matchAll(/^#define CONFIG_(\w+_(?:DECODER|ENCODER|DEMUXER|MUXER|PROTOCOL|PARSER|BSF)) 1$/gm)]
    .map(m=>m[1]).sort();
  assert.deepEqual(enabled,["AAC_ADTSTOASC_BSF","AC3_PARSER","MATROSKA_DEMUXER","MOV_MUXER",
    "MP4_MUXER","OPUS_PARSER","VP9_PARSER","VP9_SUPERFRAME_BSF"]);
}
