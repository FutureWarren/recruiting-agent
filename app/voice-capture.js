import { api, session } from './api.js';

const API='/api/workspace/interview/voice';
// A question ends by itself after one spoken question. A practice answer may pause and ends when `finish` aborts.
export async function captureVoiceQuestion(signal,onListening,onPartial,onLevel=()=>{},deviceId='',finish=null){
  let stream,context,node,source,id,timer;
  const ownerSession=session();
  const aborted=()=>new DOMException('Voice stopped','AbortError');
  const check=()=>{if(signal.aborted||session()!==ownerSession)throw aborted();};
  const release=()=>{
    if(node){node.port.onmessage=null;try{node.disconnect();}catch{}}
    try{source?.disconnect();}catch{}
    stream?.getTracks().forEach(t=>t.stop());onLevel(0);
    if(context&&context.state!=='closed')void context.close().catch(()=>{});
  };
  signal.addEventListener('abort',release,{once:true});
  try{
    check();
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone access is unavailable in this browser.');
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,...(deviceId?{deviceId:{exact:deviceId}}:{})},video:false});
    check();
    context=new AudioContext({sampleRate:16000});
    if(context.sampleRate!==16000)throw Error('This browser cannot provide 16 kHz audio.');
    await context.audioWorklet.addModule('/app/voice-worklet.js');
    check();
    const started=await api(API+'/start',{method:'POST',body:{mode:'practice',permission:true,...(finish?{purpose:'answer'}:{})},signal});
    id=started.sessionId;check();
    if(typeof id!=='string'||!id)throw Error('Voice service did not return a session.');
    source=context.createMediaStreamSource(stream);
    node=new AudioWorkletNode(context,'orbit-voice-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
    const transcript=await new Promise((resolve,reject)=>{
      let done=false,sending=false,peak=0;
      const queue=[];
      const settle=(error,value)=>{
        if(done)return;
        done=true;node.port.onmessage=null;signal.removeEventListener('abort',cancel);
        if(error)reject(error);else resolve(value||'');
      };
      const cancel=()=>settle(aborted());
      signal.addEventListener('abort',cancel,{once:true});
      timer=setTimeout(()=>settle(Error(peak<0.003?'No microphone signal. Check the selected input and microphone permissions.':'Audio received, but no complete question was transcribed. Try a short spoken question.')),finish?205000:85000);
      const pump=async()=>{
        if(sending||done||!queue.length)return;
        sending=true;
        try{
          check();
          const frames=queue.splice(0,4);
          const bytes=new Uint8Array(frames.reduce((n,f)=>n+f.length,0));
          let offset=0;
          for(const frame of frames){bytes.set(frame,offset);offset+=frame.length;}
          const reply=await api(API+'/chunk',{method:'POST',body:{sessionId:id,audio:btoa(String.fromCharCode(...bytes))},signal});
          if(done||signal.aborted)return;
          if(reply.complete){settle(null,reply.transcript);return;}
          const partial=typeof reply.partial==='string'?reply.partial:'';
          onPartial(finish?[reply.transcript,partial].filter(Boolean).join(' '):partial);
        }catch(error){settle(error);}
        finally{sending=false;if(!done&&queue.length)void pump();else if(ending)void end();}
      };
      // Send what was already said, then let the server return the whole answer.
      let ending=false;
      async function end(){
        ending=true;node.port.onmessage=null;
        if(sending||queue.length||done)return;
        try{
          const reply=await api(API+'/stop',{method:'POST',body:{sessionId:id,finish:true},signal});
          id=null;settle(null,reply.transcript);
        }catch(error){settle(error);}
      }
      if(finish)finish.addEventListener('abort',()=>void end(),{once:true});
      node.port.onmessage=e=>{
        if(done||signal.aborted||!(e.data instanceof ArrayBuffer))return;
        const view=new DataView(e.data);let sum=0;
        for(let i=0;i+1<view.byteLength;i+=2){const sample=view.getInt16(i,true)/32768;sum+=sample*sample;}
        const level=Math.sqrt(sum/(view.byteLength/2));peak=Math.max(peak,level);onLevel(level);
        queue.push(new Uint8Array(e.data));
        if(queue.length>12){settle(Error('Voice connection is too slow. Start again.'));return;}
        void pump();
      };
      node.onprocessorerror=()=>settle(Error('Microphone processing stopped.'));
      for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>settle(Error('Microphone disconnected.')),{once:true});
      if(signal.aborted){cancel();return;}
      source.connect(node);node.connect(context.destination);
      void context.resume().then(()=>{if(!done)onListening();if(finish?.aborted)void end();}).catch(error=>settle(error));
    });
    check();return String(transcript).trim().slice(0,finish?6000:1200);
  }finally{
    if(timer)clearTimeout(timer);
    signal.removeEventListener('abort',release);release();
    // Do not send the old session ID under a newly signed-in account.
    if(id&&session()===ownerSession){
      try{await api(API+'/stop',{method:'POST',body:{sessionId:id},signal:AbortSignal.timeout(4000)});}catch{}
    }
  }
}
