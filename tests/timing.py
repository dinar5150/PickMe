from pathlib import Path
import os

os.chdir(Path(__file__).resolve().parents[1])
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM"),
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    )
    p = b.new_page(viewport=dict(width=1340, height=950))
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda msg: print(msg.text[:110]) if msg.type == "error" else None)
    p.set_default_timeout(12000)
    url = "http://127.0.0.1:%s/timing.html" % server.server_port
    p.goto(url)
    assert p.evaluate("navigator.mediaDevices!==undefined && !stream && !ctx")
    for w in [320, 390, 731, 901, 1360]:
        p.set_viewport_size(dict(width=w, height=900))
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
    p.fill("#bpmInput", "180")
    p.click("#demo")
    p.wait_for_function(
        "document.querySelector('#status').textContent==='Пример завершён'"
    )
    assert p.inner_text("#missed") == "1"
    assert p.inner_text("#extra") == "0"
    p.click("#play")
    p.wait_for_function("!!stream && channelCount>0")
    p.evaluate("window.track=stream.getAudioTracks()[0]")
    p.click("#disconnect")
    assert p.evaluate("track.readyState==='ended'")
    # Virtual audio interface with a programmable return path.
    p.evaluate("""() => {
   window.inputBus=ctx.createMediaStreamDestination();
   navigator.mediaDevices.getUserMedia=async()=>inputBus.stream;
   window.returnPath=ctx.createDelay();
   returnPath.delayTime.value=.065;
   master.connect(returnPath);returnPath.connect(inputBus)
 }""")
    p.click("[data-profile=vst]")
    p.click("#play")
    p.wait_for_function("!!stream && channelCount>0")
    p.click("#calibrate")
    p.wait_for_function("document.querySelector('#status').textContent==='Измерено'")
    print("Loopback measured", p.input_value("#delay"), "ms")
    assert 55 <= int(p.input_value("#delay")) <= 150
    p.click("#play")
    p.wait_for_function(
        "document.querySelector('#advice').textContent.includes('Уберите клик')"
    )
    p.evaluate("returnPath.disconnect()")
    p.select_option("#bars", "4")
    p.click("#play")
    p.wait_for_function("!!session?.round")
    # Feed only synthetic attacks on a separate bus, 16 ms after each target.
    p.evaluate("""() => {
   const r=session.round;
   for(let i=0;i<r.slots.length;i++){
     const osc=ctx.createOscillator();
     const t=r.start+i*r.step+.081;
     osc.connect(inputBus);osc.start(t);osc.stop(t+.04);
   }
 }""")
    p.wait_for_function("document.querySelector('#status').textContent==='Готово'")
    print("Live test", p.inner_text("#accurate"), p.inner_text("#mean"))
    assert p.inner_text("#missed") == "0"
    assert p.inner_text("#extra") == "0"
    assert abs(int(p.inner_text("#mean").split()[0]) - 16) < 9
    p.click("#disconnect")
    assert not errors, errors
    print("Browser training checks passed")
