// Compile just the VP9 sample predicate. No media input, output or native remux.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createOwnedRuntimeScratch } from "./lib/owned-runtime-scratch.mjs";

const src=await readFile(new URL("../media/ffmpeg/webm-vp9-mp4.inc",import.meta.url),"utf8");
const start=src.indexOf("static int vp9_sample("),end=src.indexOf("static int setup_alac(",start);
assert.ok(start>0 && end>start);
const input=`#include <stdint.h>
#include <assert.h>
#define AV_RB24(p) (((p)[0]<<16)|((p)[1]<<8)|(p)[2])
${src.slice(start,end)}
int main(void) {
  const uint8_t key[]={0x82,0x49,0x83,0x42};
  assert(vp9_sample(key,4,1));
  assert(!vp9_sample(key,3,1));
  assert(!vp9_sample(key,4,0));
  const uint8_t inter[]={0x86,1};
  assert(vp9_sample(inter,2,0));
  const uint8_t hidden[]={0x84,1};
  assert(!vp9_sample(hidden,2,0));
  for(unsigned n=2;n<=8;n++) for(unsigned w=1;w<=4;w++) {
    unsigned size=n+2+n*w;
    uint8_t data[42]={0};
    data[n]=data[size-1]=0xc0|((w-1)<<3)|(n-1);
    for(unsigned i=0;i<n;i++) {
      data[i]=i==n-1?0x86:0x84;
      data[n+1+i*w]=1;
    }
    assert(vp9_sample(data,size,0));
    assert(!vp9_sample(data,size,1));
    data[0]=0x86;
    assert(!vp9_sample(data,size,0));
    data[0]=0x84;
    data[n-1]=0x84;
    assert(!vp9_sample(data,size,0));
    data[n-1]=0x86;
    data[n+1]=0;
    assert(!vp9_sample(data,size,0));
    data[n+1]=1;
    data[size-2]=255;
    assert(!vp9_sample(data,size,0));
    data[n]=0;
    assert(!vp9_sample(data,size,0));
    assert(!vp9_sample(data+n,size-n,0));
  }
  return 0;
}`;
const scratch=await createOwnedRuntimeScratch("vp9-sample-");
try {
  const exe=path.join(scratch.directory,process.platform==="win32"?"check.exe":"check");
  const opts={cwd:scratch.directory,env:scratch.env,windowsHide:true,timeout:30000};
  execFileSync("clang",["-std=c11","-Wall","-Wextra","-Werror","-x","c","-","-o",exe],{...opts,input});
  execFileSync(exe,[],opts);
  console.log("VP9 header and 28 indexed frame layouts passed");
} finally {await scratch.close();}
