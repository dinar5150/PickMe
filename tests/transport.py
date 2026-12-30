"""Measure offset and drift on parallel direct and MediaStream paths, no speakers or mic."""
import os
from pathlib import Path
from statistics import median
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright

os.chdir(Path(__file__).resolve().parents[1])
server = ThreadingHTTPServer(("127.0.0.1", 0), SimpleHTTPRequestHandler)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    page = browser.new_page()
    page.goto(f"http://127.0.0.1:{server.server_port}/timing.html")
    page.add_script_tag(path="tests/straight.js")
    for run in range(3):
        data = page.evaluate("""async () => {
          const ctx = new AudioContext({latencyHint:'interactive'});
          await ctx.resume();
          await ctx.audioWorklet.addModule('timing/detector.js');
          const rate = ctx.sampleRate, step = 60/137/2;
          const {audio, starts} = straight(rate, 48, step, 'repeat', .75);
          const bus = ctx.createMediaStreamDestination();
          const source = ctx.createBufferSource();
          source.buffer = ctx.createBuffer(1,audio.length,rate);
          source.buffer.copyToChannel(audio,0);
          source.connect(bus);
          function listen(node){
            const hits=[];
            const detector = new AudioWorkletNode(ctx,'pick-detector',{outputChannelCount:[1]});
            detector.port.onmessage=({data})=>{
              if(data.attack!==undefined) hits.push(Math.round(data.attack*rate));
            };
            detector.port.postMessage({threshold:-50,channel:0,step});
            node.connect(detector).connect(ctx.destination);
            return hits;
          }
          const direct=listen(source), stream=listen(ctx.createMediaStreamSource(bus.stream));
          const base=Math.round((ctx.currentTime+.1)*rate);
          const ended=new Promise(resolve=>source.onended=()=>resolve());
          source.start(base/rate);
          await ended;
          await new Promise(resolve=>setTimeout(resolve,200));
          await ctx.close();
          bus.stream.getTracks().forEach(track=>track.stop());
          return {rate,direct,stream,expected:starts.map(i=>i+base)};
        }""")
        print("run", run+1, data["rate"], "Hz")
        for path in ["direct", "stream"]:
            hits = data[path]
            expected = data["expected"]
            assert len(hits) == len(expected), (path, len(hits), len(expected))
            ms = [(h-t)*1000/data["rate"] for h,t in zip(hits, expected)]
            assert max(map(abs, ms)) < 100
            offset = median(ms[:8])
            residual = sorted(abs(x-offset) for x in ms[8:])
            print(path, "initial median, last median, residual p95, max, within 1 ms / 40",
                  round(offset,3), round(median(ms[-8:]),3), round(residual[37],3),
                  round(residual[-1],3), sum(x<=1 for x in residual))
