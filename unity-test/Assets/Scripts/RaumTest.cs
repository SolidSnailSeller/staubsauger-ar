using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using Unity.XR.CoreUtils;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.UI;
using UnityEngine.UI;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;
using TrackedPoseDriver = UnityEngine.InputSystem.XR.TrackedPoseDriver;

/// <summary>
/// Saug-AR Raumtest: reiner Technik-Test für ARCore über Unity AR Foundation.
/// - zeigt erkannte Ebenen (Boden grün, Wände blau)
/// - Ecken-Pins per Antippen (als ARCore-Anker), Umriss + Fläche + Abstand
/// - Raum-Marker (ausgedrucktes Bild) per Bilderkennung: Raum speichern / laden
/// - Drift-Messung: Anker auf Marker setzen, später Abstand Anker <-> neu erkannter Marker
/// Die ganze Szene wird per Code aufgebaut, damit das Projekt ohne Prefabs auskommt.
/// </summary>
public class RaumTest : MonoBehaviour
{
    const float MarkerBreiteM = 0.18f;          // gedruckte Breite des Markers in Metern
    const string MarkerName = "raummarker";
    const string SpeicherKey = "saugArUnityRaum1";

    // ---------- AR ----------
    ARSession m_Session;
    XROrigin m_Origin;
    ARPlaneManager m_Planes;
    ARRaycastManager m_Raycast;
    ARTrackedImageManager m_Images;
    Camera m_Cam;

    // ---------- Zustand ----------
    readonly List<GameObject> m_Pins = new List<GameObject>();
    LineRenderer m_Umriss;
    GameObject m_DriftAnker;
    float m_DriftMax, m_DriftAktuell = -1f, m_DriftWinkel;
    int m_DriftMessungen;
    ARTrackedImage m_Marker;
    bool m_MarkerAktiv;
    int m_MarkerWiedererkannt;
    float m_MarkerZuletzt = -99f;
    string m_BildStatus = "Bilderkennung startet …";
    bool m_LadenWartet;
    ARSessionState m_LetzterState;
    int m_TrackingVerloren;
    float m_VerlorenSeit = -1f, m_LetzteErholung = -1f;
    float m_Start;
    string m_Meldung = "";
    float m_MeldungBis;
    int m_Frames; float m_FpsZeit, m_Fps;

    // ---------- UI ----------
    Text m_Status;
    readonly List<RaycastResult> m_UiTreffer = new List<RaycastResult>();
    static readonly List<ARRaycastHit> s_Treffer = new List<ARRaycastHit>();
    static Shader s_Shader;
    static Font s_Font;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Starten()
    {
        if (FindAnyObjectByType<RaumTest>() == null)
            new GameObject("RaumTest").AddComponent<RaumTest>();
    }

    // =====================================================================
    // Aufbau
    // =====================================================================
    void Awake()
    {
        Application.targetFrameRate = 60;
        Screen.sleepTimeout = SleepTimeout.NeverSleep;
        Screen.orientation = ScreenOrientation.Portrait;
        m_Start = Time.time;

        // AR Session (+ Input-Manager, damit die Handy-Position im Input System ankommt)
        var sessionGO = new GameObject("AR Session");
        m_Session = sessionGO.AddComponent<ARSession>();
        sessionGO.AddComponent<ARInputManager>();

        // XR Origin mit Kamera – erst inaktiv aufbauen, dann einschalten
        var originGO = new GameObject("XR Origin");
        originGO.SetActive(false);
        m_Origin = originGO.AddComponent<XROrigin>();
        var offset = new GameObject("Camera Offset");
        offset.transform.SetParent(originGO.transform, false);

        var camGO = new GameObject("AR Camera");
        camGO.tag = "MainCamera";
        camGO.transform.SetParent(offset.transform, false);
        m_Cam = camGO.AddComponent<Camera>();
        m_Cam.clearFlags = CameraClearFlags.SolidColor;
        m_Cam.backgroundColor = Color.black;
        m_Cam.nearClipPlane = 0.05f;
        m_Cam.farClipPlane = 30f;
        camGO.AddComponent<ARCameraManager>();
        camGO.AddComponent<ARCameraBackground>();
        var tpd = camGO.AddComponent<TrackedPoseDriver>();
        tpd.trackingType = TrackedPoseDriver.TrackingType.RotationAndPosition;
        tpd.updateType = TrackedPoseDriver.UpdateType.UpdateAndBeforeRender;
        tpd.positionInput = new InputActionProperty(Aktion("Position", "Vector3",
            "<XRHMD>/centerEyePosition", "<HandheldARInputDevice>/devicePosition"));
        tpd.rotationInput = new InputActionProperty(Aktion("Rotation", "Quaternion",
            "<XRHMD>/centerEyeRotation", "<HandheldARInputDevice>/deviceRotation"));
        tpd.trackingStateInput = new InputActionProperty(Aktion("Tracking State", "Integer",
            "<XRHMD>/trackingState", "<HandheldARInputDevice>/trackingState"));

        m_Origin.Camera = m_Cam;
        m_Origin.CameraFloorOffsetObject = offset;

        m_Raycast = originGO.AddComponent<ARRaycastManager>();
        originGO.AddComponent<ARAnchorManager>();
        m_Planes = originGO.AddComponent<ARPlaneManager>();
        m_Planes.requestedDetectionMode = PlaneDetectionMode.Horizontal | PlaneDetectionMode.Vertical;
        m_Images = originGO.AddComponent<ARTrackedImageManager>();
        m_Images.enabled = false; // erst mit Bild-Bibliothek einschalten
        originGO.SetActive(true);

        // Umriss-Linie durch die Pins
        var u = new GameObject("Umriss");
        m_Umriss = u.AddComponent<LineRenderer>();
        m_Umriss.useWorldSpace = true;
        m_Umriss.widthMultiplier = 0.01f;
        m_Umriss.sharedMaterial = NeuesMaterial(new Color(1f, 0.55f, 0f, 1f), true);
        m_Umriss.positionCount = 0;

        BaueUI();
        StartCoroutine(BildErkennungStarten());
    }

    static InputAction Aktion(string name, string typ, params string[] bindings)
    {
        var a = new InputAction(name, InputActionType.Value, expectedControlType: typ);
        foreach (var b in bindings) a.AddBinding(b);
        a.Enable();
        return a;
    }

    public static Material NeuesMaterial(Color c, bool zSchreiben)
    {
        if (s_Shader == null) s_Shader = Shader.Find("SaugAR/Unlit");
        var m = s_Shader != null ? new Material(s_Shader) : new Material(Canvas.GetDefaultCanvasMaterial());
        m.color = c;
        if (s_Shader != null) m.SetFloat("_ZWrite", zSchreiben ? 1f : 0f);
        m.renderQueue = zSchreiben ? 2450 : 3000;
        return m;
    }

    IEnumerator BildErkennungStarten()
    {
        // Warten, bis ARCore wirklich läuft. (Vorher war "Ready" zu früh: die native ARCore-Sitzung
        // gab es noch nicht, deshalb wurde das Marker-Bild mit ErrorUnknown abgelehnt.)
        while (ARSession.state != ARSessionState.SessionTracking)
        {
            if (ARSession.state == ARSessionState.Unsupported) { m_BildStatus = "ARCore wird nicht unterstützt"; yield break; }
            m_BildStatus = "Bilderkennung wartet auf Tracking …";
            yield return null;
        }
        yield return new WaitForSeconds(0.5f);

        // Weg 1: fertige Bibliothek aus dem Build (vom Editor angelegt, von arcoreimg vorbereitet)
        var fertig = Resources.Load<XRReferenceImageLibrary>("RaumMarkerBibliothek");
        bool fertigOk = false;
        if (fertig != null && fertig.count > 0 && fertig.dataStore.TryGetValue("com.unity.xr.arcore", out var arcoreDaten) && arcoreDaten != null && arcoreDaten.Length > 0)
        {
            try
            {
                m_Images.referenceLibrary = fertig;
                m_Images.requestedMaxNumberOfMovingImages = 1;
                m_Images.enabled = true;
                m_BildStatus = "Marker bereit (" + (MarkerBreiteM * 100f).ToString("0") + " cm, Bibliothek)";
                fertigOk = true;
            }
            catch (Exception e)
            {
                Debug.LogWarning("Fertige Bibliothek ging nicht: " + e);
                m_BildStatus = "Bibliothek-Fehler: " + e.Message + " – versuche Laufzeit-Weg";
            }
        }
        if (fertigOk) yield break;

        // Weg 2 (Ersatz): Bild zur Laufzeit hinzufügen, mit Wiederholungen
        var daten = Resources.Load<TextAsset>(MarkerName);
        if (daten == null) { m_BildStatus = "Marker-Bild fehlt im Projekt"; yield break; }
        var tex = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        tex.LoadImage(daten.bytes);

        m_Images.enabled = true;
        yield return null;
        string letzter = "";
        for (int versuch = 1; versuch <= 5; versuch++)
        {
            MutableRuntimeReferenceImageLibrary lib = null;
            try { lib = m_Images.CreateRuntimeLibrary() as MutableRuntimeReferenceImageLibrary; }
            catch (Exception e) { letzter = e.Message; }
            if (lib != null)
            {
                var job = lib.ScheduleAddImageWithValidationJob(tex, MarkerName, MarkerBreiteM);
                while (!job.jobHandle.IsCompleted) yield return null;
                job.jobHandle.Complete();
                if (job.status == AddReferenceImageJobStatus.Success)
                {
                    m_Images.referenceLibrary = lib;
                    m_Images.requestedMaxNumberOfMovingImages = 1;
                    m_BildStatus = "Marker bereit (" + (MarkerBreiteM * 100f).ToString("0") + " cm, Laufzeit, Versuch " + versuch + ")";
                    yield break;
                }
                letzter = job.status.ToString();
            }
            m_BildStatus = "Marker-Bild abgelehnt: " + letzter + " (Versuch " + versuch + "/5)";
            yield return new WaitForSeconds(2f);
        }
    }

    // =====================================================================
    // Laufender Betrieb
    // =====================================================================
    void Update()
    {
        // FPS
        m_Frames++;
        if (Time.unscaledTime - m_FpsZeit > 1f) { m_Fps = m_Frames / (Time.unscaledTime - m_FpsZeit); m_Frames = 0; m_FpsZeit = Time.unscaledTime; }

        // Tracking-Verluste zählen
        var st = ARSession.state;
        if (m_LetzterState == ARSessionState.SessionTracking && st != ARSessionState.SessionTracking)
        {
            m_TrackingVerloren++;
            m_VerlorenSeit = Time.time;
        }
        if (st == ARSessionState.SessionTracking && m_VerlorenSeit >= 0f)
        {
            m_LetzteErholung = Time.time - m_VerlorenSeit;
            m_VerlorenSeit = -1f;
        }
        m_LetzterState = st;

        foreach (var p in m_Planes.trackables)
            if (p.GetComponent<PlaneVisual>() == null) p.gameObject.AddComponent<PlaneVisual>();

        MarkerAktualisieren();
        AntippenPruefen();
        UmrissAktualisieren();

        if (Time.frameCount % 6 == 0) m_Status.text = StatusText();
    }

    void MarkerAktualisieren()
    {
        bool aktiv = false;
        if (m_Images.enabled)
        {
            foreach (var img in m_Images.trackables)
            {
                if (img.referenceImage.name != MarkerName) continue;
                if (img.GetComponent<LineRenderer>() == null) MarkerRahmen(img);
                if (img.trackingState == TrackingState.Tracking) { m_Marker = img; aktiv = true; }
            }
        }
        if (aktiv && !m_MarkerAktiv) m_MarkerWiedererkannt++;
        m_MarkerAktiv = aktiv;
        if (aktiv) m_MarkerZuletzt = Time.time;

        if (aktiv && m_DriftAnker != null)
        {
            m_DriftAktuell = Vector3.Distance(m_DriftAnker.transform.position, m_Marker.transform.position);
            m_DriftWinkel = Quaternion.Angle(m_DriftAnker.transform.rotation, m_Marker.transform.rotation);
            m_DriftMax = Mathf.Max(m_DriftMax, m_DriftAktuell);
            m_DriftMessungen++;
        }

        if (aktiv && m_LadenWartet) { m_LadenWartet = false; RaumLaden(); }
    }

    void MarkerRahmen(ARTrackedImage img)
    {
        var lr = img.gameObject.AddComponent<LineRenderer>();
        lr.useWorldSpace = false;
        lr.loop = true;
        lr.widthMultiplier = 0.008f;
        lr.sharedMaterial = NeuesMaterial(new Color(1f, 0.1f, 0.8f, 1f), true);
        float h = MarkerBreiteM / 2f;
        lr.positionCount = 4;
        lr.SetPosition(0, new Vector3(-h, 0.003f, -h));
        lr.SetPosition(1, new Vector3(h, 0.003f, -h));
        lr.SetPosition(2, new Vector3(h, 0.003f, h));
        lr.SetPosition(3, new Vector3(-h, 0.003f, h));
    }

    void AntippenPruefen()
    {
        var ts = Touchscreen.current;
        if (ts == null || !ts.primaryTouch.press.wasPressedThisFrame) return;
        Vector2 pos = ts.primaryTouch.position.ReadValue();
        if (UeberUI(pos)) return;
        if (m_Raycast.Raycast(pos, s_Treffer, TrackableType.PlaneWithinPolygon))
            PinSetzen(s_Treffer[0].pose.position);
        else
            Meldung("Keine Ebene getroffen – erst Boden langsam abfilmen.");
    }

    bool UeberUI(Vector2 pos)
    {
        if (EventSystem.current == null) return false;
        var ped = new PointerEventData(EventSystem.current) { position = pos };
        m_UiTreffer.Clear();
        EventSystem.current.RaycastAll(ped, m_UiTreffer);
        return m_UiTreffer.Count > 0;
    }

    GameObject PinSetzen(Vector3 pos)
    {
        var go = new GameObject("Pin " + (m_Pins.Count + 1));
        go.transform.position = pos;
        go.AddComponent<ARAnchor>(); // ARCore-Anker: wird von ARCore nachgeführt

        var stab = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        Destroy(stab.GetComponent<Collider>());
        stab.transform.SetParent(go.transform, false);
        stab.transform.localScale = new Vector3(0.008f, 0.05f, 0.008f);
        stab.transform.localPosition = new Vector3(0, 0.05f, 0);
        stab.GetComponent<Renderer>().sharedMaterial = NeuesMaterial(new Color(1f, 0.55f, 0f, 1f), true);

        var kopf = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        Destroy(kopf.GetComponent<Collider>());
        kopf.transform.SetParent(go.transform, false);
        kopf.transform.localScale = Vector3.one * 0.03f;
        kopf.transform.localPosition = new Vector3(0, 0.1f, 0);
        kopf.GetComponent<Renderer>().sharedMaterial = NeuesMaterial(new Color(1f, 0.2f, 0.1f, 1f), true);

        m_Pins.Add(go);
        return go;
    }

    void UmrissAktualisieren()
    {
        int n = m_Pins.Count;
        m_Umriss.positionCount = n;
        m_Umriss.loop = n >= 3;
        for (int i = 0; i < n; i++) m_Umriss.SetPosition(i, m_Pins[i].transform.position + Vector3.up * 0.005f);
    }

    // =====================================================================
    // Knöpfe
    // =====================================================================
    void PinsLoeschen()
    {
        foreach (var p in m_Pins) Destroy(p);
        m_Pins.Clear();
        Meldung("Pins gelöscht.");
    }

    void DriftReferenz()
    {
        if (!m_MarkerAktiv) { Meldung("Erst den Marker ins Bild nehmen (pinker Rahmen)."); return; }
        if (m_DriftAnker != null) Destroy(m_DriftAnker);
        m_DriftAnker = new GameObject("Drift-Anker");
        m_DriftAnker.transform.SetPositionAndRotation(m_Marker.transform.position, m_Marker.transform.rotation);
        m_DriftAnker.AddComponent<ARAnchor>();
        var lr = m_DriftAnker.AddComponent<LineRenderer>();
        lr.useWorldSpace = false; lr.loop = true; lr.widthMultiplier = 0.006f;
        lr.sharedMaterial = NeuesMaterial(new Color(0.1f, 1f, 1f, 1f), true);
        float h = MarkerBreiteM / 2f + 0.02f;
        lr.positionCount = 4;
        lr.SetPosition(0, new Vector3(-h, 0.004f, -h)); lr.SetPosition(1, new Vector3(h, 0.004f, -h));
        lr.SetPosition(2, new Vector3(h, 0.004f, h)); lr.SetPosition(3, new Vector3(-h, 0.004f, h));
        m_DriftMax = 0f; m_DriftAktuell = -1f; m_DriftMessungen = 0;
        Meldung("Drift-Anker gesetzt. Jetzt durch den Raum gehen und wieder zum Marker zurück.");
    }

    [Serializable] class Raum { public List<Vector3> ecken = new List<Vector3>(); public string zeit; }

    void RaumSpeichern()
    {
        if (!m_MarkerAktiv) { Meldung("Zum Speichern muss der Marker im Bild sein."); return; }
        if (m_Pins.Count == 0) { Meldung("Erst Ecken antippen (Pins setzen)."); return; }
        var r = new Raum { zeit = DateTime.Now.ToString("dd.MM. HH:mm") };
        var mt = m_Marker.transform;
        foreach (var p in m_Pins) r.ecken.Add(mt.InverseTransformPoint(p.transform.position));
        PlayerPrefs.SetString(SpeicherKey, JsonUtility.ToJson(r));
        PlayerPrefs.Save();
        Meldung(r.ecken.Count + " Ecken relativ zum Marker gespeichert.");
    }

    void RaumLaden()
    {
        var json = PlayerPrefs.GetString(SpeicherKey, "");
        if (string.IsNullOrEmpty(json)) { Meldung("Noch kein Raum gespeichert."); return; }
        if (!m_MarkerAktiv) { m_LadenWartet = true; Meldung("Marker anschauen – der Raum wird geladen, sobald er erkannt ist."); return; }
        var r = JsonUtility.FromJson<Raum>(json);
        foreach (var p in m_Pins) Destroy(p);
        m_Pins.Clear();
        var mt = m_Marker.transform;
        foreach (var e in r.ecken) PinSetzen(mt.TransformPoint(e));
        Meldung(r.ecken.Count + " Ecken geladen (gespeichert " + r.zeit + "). Passen sie zu den echten Ecken?");
    }

    void NeuStarten()
    {
        PinsLoeschen();
        if (m_DriftAnker != null) Destroy(m_DriftAnker);
        m_DriftAnker = null; m_DriftMax = 0f; m_DriftAktuell = -1f;
        m_TrackingVerloren = 0; m_MarkerWiedererkannt = 0;
        m_Session.Reset();
        Meldung("AR neu gestartet.");
    }

    void WerteKopieren()
    {
        GUIUtility.systemCopyBuffer = "Saug-AR Unity-Raumtest\n" + StatusText();
        Meldung("Werte kopiert – im Chat einfügen.");
    }

    void Meldung(string t) { m_Meldung = t; m_MeldungBis = Time.time + 5f; }

    // =====================================================================
    // Statusanzeige
    // =====================================================================
    string StatusText()
    {
        int boden = 0, waende = 0, andere = 0;
        float bodenFlaeche = 0f, groessteBoden = 0f;
        float tiefsterBoden = float.MaxValue;
        foreach (var p in m_Planes.trackables)
        {
            if (p.subsumedBy != null) continue;
            float a = p.size.x * p.size.y;
            if (p.alignment == PlaneAlignment.HorizontalUp)
            {
                boden++; bodenFlaeche += a; groessteBoden = Mathf.Max(groessteBoden, a);
                tiefsterBoden = Mathf.Min(tiefsterBoden, p.transform.position.y);
            }
            else if (p.alignment == PlaneAlignment.Vertical) waende++;
            else andere++;
        }

        var sb = new StringBuilder();
        sb.Append("AR: ").Append(ARSession.state);
        if (ARSession.state != ARSessionState.SessionTracking) sb.Append(" (").Append(ARSession.notTrackingReason).Append(')');
        sb.Append("   ").Append(m_Fps.ToString("0")).Append(" fps   ").Append((Time.time - m_Start).ToString("0")).Append(" s\n");
        sb.Append("Tracking verloren: ").Append(m_TrackingVerloren).Append('x');
        if (m_LetzteErholung >= 0f) sb.Append(" (zuletzt nach ").Append(m_LetzteErholung.ToString("0.0")).Append(" s wieder da)");
        sb.Append('\n');
        sb.Append("Böden/Tische: ").Append(boden).Append(" (").Append(bodenFlaeche.ToString("0.0")).Append(" m², größte ")
          .Append(groessteBoden.ToString("0.0")).Append(" m²)   Wände: ").Append(waende).Append("   sonst: ").Append(andere).Append('\n');
        if (boden > 0 && m_Cam != null)
            sb.Append("Handy über tiefstem Boden: ").Append(((m_Cam.transform.position.y - tiefsterBoden) * 100f).ToString("0")).Append(" cm\n");

        sb.Append("Pins: ").Append(m_Pins.Count);
        if (m_Pins.Count >= 2)
        {
            float letzte = Vector3.Distance(m_Pins[m_Pins.Count - 1].transform.position, m_Pins[m_Pins.Count - 2].transform.position);
            sb.Append("   letzter Abstand: ").Append((letzte * 100f).ToString("0.0")).Append(" cm");
        }
        if (m_Pins.Count >= 3) sb.Append("   Fläche: ").Append(PolyFlaeche().ToString("0.00")).Append(" m²");
        sb.Append('\n');

        sb.Append("Marker: ").Append(m_MarkerAktiv ? "ERKANNT" : (m_MarkerZuletzt > 0 ? "zuletzt vor " + (Time.time - m_MarkerZuletzt).ToString("0") + " s" : "noch nicht gesehen"))
          .Append("   (").Append(m_BildStatus).Append(")   wiedererkannt: ").Append(m_MarkerWiedererkannt).Append("x\n");
        if (m_DriftAnker != null)
        {
            sb.Append("Drift: ");
            if (m_DriftAktuell >= 0f)
                sb.Append((m_DriftAktuell * 100f).ToString("0.0")).Append(" cm, ").Append(m_DriftWinkel.ToString("0.0")).Append("° (max ")
                  .Append((m_DriftMax * 100f).ToString("0.0")).Append(" cm)");
            else sb.Append("Marker wieder ins Bild nehmen");
            sb.Append('\n');
        }
        if (Time.time < m_MeldungBis) sb.Append("» ").Append(m_Meldung);
        return sb.ToString();
    }

    float PolyFlaeche()
    {
        float s = 0f;
        int n = m_Pins.Count;
        for (int i = 0; i < n; i++)
        {
            Vector3 a = m_Pins[i].transform.position, b = m_Pins[(i + 1) % n].transform.position;
            s += a.x * b.z - b.x * a.z;
        }
        return Mathf.Abs(s) / 2f;
    }

    // =====================================================================
    // UI (uGUI per Code)
    // =====================================================================
    void BaueUI()
    {
        s_Font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

        var es = new GameObject("EventSystem");
        es.AddComponent<EventSystem>();
        var modul = es.AddComponent<InputSystemUIInputModule>();
        modul.AssignDefaultActions();

        var cgo = new GameObject("UI");
        var canvas = cgo.AddComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        var scaler = cgo.AddComponent<CanvasScaler>();
        scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution = new Vector2(1080, 2340);
        scaler.matchWidthOrHeight = 0f;
        cgo.AddComponent<GraphicRaycaster>();

        var safe = NeuesRect(cgo.transform, "Sicher", Vector2.zero, Vector2.one);
        safe.gameObject.AddComponent<SafeArea>();

        // Statusfeld oben
        var oben = NeuesRect(safe, "Status", new Vector2(0, 1), new Vector2(1, 1));
        oben.pivot = new Vector2(0.5f, 1);
        oben.sizeDelta = new Vector2(0, 560);
        var bg = oben.gameObject.AddComponent<Image>();
        bg.color = new Color(0, 0, 0, 0.55f);
        bg.raycastTarget = true;
        m_Status = TextObj(oben, 30, TextAnchor.UpperLeft);
        var trt = m_Status.rectTransform;
        trt.offsetMin = new Vector2(24, 16); trt.offsetMax = new Vector2(-24, -16);

        // Knöpfe unten (2 Reihen à 4)
        var unten = NeuesRect(safe, "Knoepfe", new Vector2(0, 0), new Vector2(1, 0));
        unten.pivot = new Vector2(0.5f, 0);
        unten.sizeDelta = new Vector2(0, 330);
        var grid = unten.gameObject.AddComponent<GridLayoutGroup>();
        grid.padding = new RectOffset(16, 16, 16, 16);
        grid.cellSize = new Vector2(250, 140);
        grid.spacing = new Vector2(12, 12);
        grid.childAlignment = TextAnchor.LowerCenter;
        grid.constraint = GridLayoutGroup.Constraint.FixedColumnCount;
        grid.constraintCount = 4;

        Knopf(unten, "Ebenen\nan/aus", () => { PlaneVisual.Sichtbar = !PlaneVisual.Sichtbar; });
        Knopf(unten, "Pins\nlöschen", PinsLoeschen);
        Knopf(unten, "Letzten Pin\nweg", () => { if (m_Pins.Count > 0) { Destroy(m_Pins[m_Pins.Count - 1]); m_Pins.RemoveAt(m_Pins.Count - 1); } });
        Knopf(unten, "Drift-Anker\nauf Marker", DriftReferenz);
        Knopf(unten, "Raum\nspeichern", RaumSpeichern);
        Knopf(unten, "Raum\nladen", RaumLaden);
        Knopf(unten, "Werte\nkopieren", WerteKopieren);
        Knopf(unten, "AR neu\nstarten", NeuStarten);
    }

    static RectTransform NeuesRect(Transform parent, string name, Vector2 min, Vector2 max)
    {
        var go = new GameObject(name, typeof(RectTransform));
        var rt = (RectTransform)go.transform;
        rt.SetParent(parent, false);
        rt.anchorMin = min; rt.anchorMax = max;
        rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
        return rt;
    }

    static Text TextObj(Transform parent, int groesse, TextAnchor ausrichtung)
    {
        var rt = NeuesRect(parent, "Text", Vector2.zero, Vector2.one);
        var t = rt.gameObject.AddComponent<Text>();
        t.font = s_Font;
        t.fontSize = groesse;
        t.color = Color.white;
        t.alignment = ausrichtung;
        t.horizontalOverflow = HorizontalWrapMode.Wrap;
        t.verticalOverflow = VerticalWrapMode.Overflow;
        t.raycastTarget = false;
        return t;
    }

    static void Knopf(Transform parent, string beschriftung, UnityEngine.Events.UnityAction aktion)
    {
        var go = new GameObject(beschriftung.Replace("\n", " "), typeof(RectTransform));
        go.transform.SetParent(parent, false);
        var img = go.AddComponent<Image>();
        img.color = new Color(0.12f, 0.12f, 0.15f, 0.85f);
        var b = go.AddComponent<Button>();
        b.targetGraphic = img;
        b.onClick.AddListener(aktion);
        var t = TextObj(go.transform, 32, TextAnchor.MiddleCenter);
        t.text = beschriftung;
    }
}

/// <summary>Hält die UI innerhalb des sichtbaren Bereichs (Kamera-Loch, Gestenleiste).</summary>
public class SafeArea : MonoBehaviour
{
    Rect m_Letzte;
    void Update()
    {
        var s = Screen.safeArea;
        if (s == m_Letzte || Screen.width == 0) return;
        m_Letzte = s;
        var rt = (RectTransform)transform;
        rt.anchorMin = new Vector2(s.xMin / Screen.width, s.yMin / Screen.height);
        rt.anchorMax = new Vector2(s.xMax / Screen.width, s.yMax / Screen.height);
        rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
    }
}
