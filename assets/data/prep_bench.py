import numpy as np, json, os
out = {}
for name in ['loaded','noload']:
    d = np.load(name+'.npy'); t,c3,c4 = d.T; dt = t[1]-t[0]; df = c4 - c3
    nb = 1500; L = len(t)//nb; sl = slice(0, nb*L)
    r3 = lambda a: np.round(a, 3).tolist()
    env = lambda x: dict(mn=r3(x[sl].reshape(nb,L).min(1)), mx=r3(x[sl].reshape(nb,L).max(1)), av=r3(x[sl].reshape(nb,L).mean(1)))
    ov = dict(t0=round(float(t[0]),5), dt=float(L*dt), ch3=env(c3), ch4=env(c4), d=env(df))
    sm = np.convolve(c3, np.ones(25)/25, 'same'); k = np.where((t>-5)&(sm<1.5))[0][0]; tz = t[k]
    m = np.where((t>=tz-0.2)&(t<=tz+0.3))[0][::3]
    zm = dict(t0=round(float(t[m[0]]),5), dt=float(3*dt), ch3=r3(c3[m]), ch4=r3(c4[m]))
    w = int(0.05/dt); smo = np.convolve(c3, np.ones(w)/w, 'same')
    steady = (np.abs(np.roll(smo,-w)-np.roll(smo,w)) < 0.01) & (np.abs(t) < 9.8)
    idx = np.where((t>=tz-0.1)&(t<=tz+0.2))[0]
    lag = min(range(-400,400), key=lambda s: np.mean((c4[idx]-c3[idx+s])**2))
    out[name] = dict(ov=ov, zoom=zm, stats=dict(rms=round(float(np.sqrt(np.mean(df[steady]**2))),4), bias=round(float(df[steady].mean()),4),
                     ch4LeadMs=round(lag*dt*1000,1), fullScale=round(float(np.percentile(np.abs(c3-1.5),99.5)),3)))
    print(name, out[name]['stats'])
os.makedirs('/home/claude/kalman-lecture/assets/data', exist_ok=True)
open('/home/claude/kalman-lecture/assets/data/bench-data.js','w').write(
  '/* Bench data, induction machine, speed-sensorless EKF. Scope captures (Tektronix MSO44B), CH3 and CH4,\n'
  '   80 us sampling, 20 s records, decimated for the deck by bench/prep3.py: min/max/mean per bucket for the\n'
  '   overview, every 3rd sample around the reversal for the zoom. Values are the raw DAC volts. */\n'
  'window.BENCH = ' + json.dumps(out, separators=(',',':')) + ';\n')
print(os.path.getsize('/home/claude/kalman-lecture/assets/data/bench-data.js')//1024, 'KB')
