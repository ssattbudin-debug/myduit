# MyDUIT – Malaysian Ringgit Banknote Reader for the Visually Impaired

DITI 3113 Applied Artificial Intelligence · Group Project · Sem 1 2026/2027 · UTeM

MyDUIT is a mobile web app. It recognises Malaysian banknotes (RM1, RM5, RM10, RM20, RM50, RM100) through the phone camera and **reads the value aloud** in Bahasa Melayu or English. The model is trained in **Google Teachable Machine** and runs in the browser with **TensorFlow.js**. Voice output uses the **Web Speech API**.

---

## 1. What's in this folder

```
myduit/
├── index.html            ← the MyDUIT scanner app (what the user opens)
├── evaluate.html         ← testing & performance analysis page (for the report)
├── css/style.css         ← high-contrast design for low-vision users
├── css/evaluate.css
├── js/common.js          ← model loading, decision logic, BM/EN voice, number-to-words
├── js/app.js             ← real-time scanner
├── js/evaluate.js        ← confusion matrix, accuracy, precision/recall/F1, CSV/PNG export
├── lib/                  ← TensorFlow.js 1.3.1 + Teachable Machine image library (included, no CDN needed)
├── model/                ← PUT YOUR EXPORTED TEACHABLE MACHINE FILES HERE
└── docs/                 ← solution design diagrams (flowchart + system architecture)
```

## 2. Features (use these in the report: "Solution Design")

| Feature | How it works |
|---|---|
| Real-time detection | Camera frame every ~120 ms, centre-cropped to 224 × 224, then classified by the TM model |
| **Decision logic** | A result is accepted only if the **same class** has **≥ 85% confidence** for **≥ 1 second**. This stops wrong answers while the note is still moving. Both values can be changed in Settings. |
| No repeated announcements | The same note is spoken once. When the note is removed (the "No Note" class), the app is ready for the next note. |
| Voice output | Web Speech API, **Bahasa Melayu** ("Sepuluh ringgit") or **English** ("Ten ringgit") |
| Counting mode | Adds every note and says the running total: "Lima puluh ringgit. Jumlah tujuh puluh ringgit" |
| Voice guidance | If the model is unsure for more than 2.5 s it says "Pegang wang kertas dengan stabil dan dekat sedikit" |
| Vibration | RM1 = 1 pulse … RM100 = 6 pulses (Android phones) |
| Accessibility | Tap anywhere to start, tap the camera to repeat, long-press to clear the total, very large yellow-on-black text, big buttons, screen-reader labels |
| Evaluation page | Live trials and held-out image test → confusion matrix, accuracy, precision, recall, F1, response time, accuracy per condition. Export as CSV/PNG |

Keyboard shortcuts (laptop demo): **Space** repeat · **M** mode · **T** say total · **R** reset · **L** language.

---

## 3. Step-by-step: collect data and train the model

### 3.1 Classes (create exactly these 7 in Teachable Machine → Image Project → Standard image model)

`RM1` · `RM5` · `RM10` · `RM20` · `RM50` · `RM100` · `No Note`

> Class names must contain the number (e.g. `RM10`). The app reads the value from the name. `No Note` (no number) is the "nothing / background" class. It is **very important**: without it, the model will always guess a banknote.

### 3.2 Data collection plan (all 4 members)

| Item | Target |
|---|---|
| Images per class | **300+** in total (≈ 75–100 per member) |
| Both sides | Front **and** back of each note |
| Variation | flat, folded in half, slightly crumpled, tilted, near/far, finger covering a corner |
| Lighting | bright room, dim room, outdoor/daylight, yellow light |
| Backgrounds | table, hand only, cloth, wallet |
| No Note class | empty hand, table, phone, receipt, IC card, other paper, coins |
| **Test set** | Keep **20–30 extra photos per class** that are **NOT uploaded** to Teachable Machine. Use them later in `evaluate.html`. |

Tips:

- Taking photos with the **phone's rear camera** and uploading them gives the best match to how the app is used.
- Teachable Machine's laptop **webcam** mirrors the image. If most training images come from the webcam, turn on **Settings → Mirror image** in the app and compare accuracy.
- Bank Negara rules on reproducing banknotes: in the report and slides use small or partly cropped note images, not full high-resolution scans.

### 3.3 Train

1. Open <https://teachablemachine.withgoogle.com/> → **Get Started → Image Project → Standard image model**.
2. Create the 7 classes and add images (Upload, or Webcam → Hold to Record).
3. Click **Advanced**. Start with Epochs **50**, Batch size **16**, Learning rate **0.001**, then click **Train Model**.
4. Click **Advanced → Under the hood**. **Screenshot the accuracy per class, the confusion matrix and the accuracy/loss per epoch graphs.** These go into the report's *Model Development* section.
5. Try 2–3 settings (e.g. 50 vs 100 epochs) and record the results in a table. That's good material for *Model Testing & Performance Analysis*.

### 3.4 Export

**Export Model → Tensorflow.js.** Choose one:

- **Option A – Upload (shareable link):** click *Upload my model* and copy the link, e.g. `https://teachablemachine.withgoogle.com/models/AbCdEf123/`. In the app, open ⚙ Settings, paste the link and press **Load model**. (Needs internet.)
- **Option B – Download:** download the zip, unzip it, and copy `model.json`, `metadata.json` and `weights.bin` into the **`model/`** folder. The app loads `./model/` automatically. Include this in your source-file submission.

---

## 4. Run the app

The camera only works over **HTTPS** or **localhost**. Do **not** double-click `index.html`.

**On a laptop (testing):**

- **VS Code:** install the *Live Server* extension, right-click `index.html` → *Open with Live Server*, or
- **Python:** in this folder run `python -m http.server 8000` and open <http://localhost:8000>.

**On a phone (demo / video), free hosting with HTTPS:**

- **GitHub Pages:** create a public repo, upload everything in this folder, then go to *Settings → Pages → Deploy from branch (main / root)*. After about a minute you get `https://<username>.github.io/<repo>/`.
- **Netlify Drop:** drag this folder onto <https://app.netlify.com/drop>.

Open the link on the phone, tap the screen, allow the camera, and point a note at it.

**Demo mode (no model needed):** open `index.html?demo` and press keys 1–6 to simulate notes (0 = no note). Use this only to rehearse the interface. It is labelled "DEMO MODE" and is **not** the AI.

---

## 5. Testing & performance analysis (`evaluate.html`)

Open `evaluate.html` (link at the bottom of the app). It uses the **same decision rule** as the scanner.

**A. Held-out image test set (objective accuracy)**

1. Put your test photos into folders named after the classes:
   ```
   test/RM1/…  test/RM5/…  test/RM10/…  test/RM20/…  test/RM50/…  test/RM100/…  test/No Note/…
   ```
   Optional sub-folders become the *condition*: `test/RM10/Folded/…`, `test/RM10/Dim light/…`
2. Section 3 → **Choose a folder** → select `test/`. All images are classified at once.

**B. Live trials (real usage)**

1. **Start camera**, click the **actual** note (or press 1–7), choose the **condition**, and type the tester's name.
2. Hold the note in the frame and press **Run trial** (or Enter). The page records the prediction and the **response time**.
3. Suggested protocol: **5 trials × 6 notes × 4 conditions** (Normal, Back side, Folded, Dim light) = 120 trials, shared between the 4 members.

**Results:** accuracy, macro F1, average response time, **confusion matrix**, per-class precision/recall/F1, and accuracy per condition. Use the filters to compare methods or conditions. Export **Trials CSV**, **Summary CSV** and **Confusion matrix PNG** for the report.

Results are saved in the browser, so refreshing doesn't lose them. Use *Clear all* to start again.

---

## 6. Mapping to the marking scheme

| Rubric item | Where it comes from |
|---|---|
| Solution Design (2) | `docs/solution-flowchart.png`, `docs/system-architecture.png`, feature table above |
| Model Development & Implementation in TM (3) | Classes, dataset table, training settings, *Under the hood* screenshots, exported model in `model/` |
| Model Testing & Performance Analysis (2) | `evaluate.html` results: confusion matrix, per-class table, per-condition table, response time, plus *why* errors happen (e.g. RM1 vs RM50 have similar blue tones, folded notes hide the number) |
| Video: analysis of results (1) | Show the confusion matrix PNG and explain the weakest class/condition |

## 7. Known limitations (state these honestly in the report)

- It only recognises the current 4th-series notes. Older series, RM2 and commemorative notes (RM60/RM600) are out of scope.
- It is not a counterfeit detector: a colour photocopy may be read as real.
- Performance drops in very dim light and when most of the note is covered.
- Voice quality depends on the phone. If no Malay voice is installed, an Indonesian or the default voice is used.
- On iPhone, vibration is not supported by Safari.

## 8. Technology

HTML5 · CSS3 · JavaScript · TensorFlow.js 1.3.1 · @teachablemachine/image 0.8.5 · Web Speech API · MediaDevices getUserMedia · Vibration API.
