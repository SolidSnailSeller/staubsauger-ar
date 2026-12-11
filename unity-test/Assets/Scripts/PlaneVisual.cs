using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

/// <summary>
/// Zeichnet eine erkannte ARCore-Ebene als halbdurchsichtige Fläche mit Rand.
/// Boden/Tisch (waagerecht) = grün, Wand (senkrecht) = blau, schräg/Decke = grau.
/// </summary>
[RequireComponent(typeof(ARPlane))]
public class PlaneVisual : MonoBehaviour
{
    public static bool Sichtbar = true;

    ARPlane m_Plane;
    Mesh m_Mesh;
    MeshRenderer m_Renderer;
    LineRenderer m_Line;
    readonly List<Vector3> m_Verts = new List<Vector3>();
    readonly List<int> m_Tris = new List<int>();

    void Awake()
    {
        m_Plane = GetComponent<ARPlane>();
        m_Mesh = new Mesh { name = "Ebene" };
        gameObject.AddComponent<MeshFilter>().sharedMesh = m_Mesh;
        m_Renderer = gameObject.AddComponent<MeshRenderer>();
        m_Renderer.sharedMaterial = RaumTest.NeuesMaterial(Farbe(0.28f), false);

        m_Line = gameObject.AddComponent<LineRenderer>();
        m_Line.useWorldSpace = false;
        m_Line.loop = true;
        m_Line.widthMultiplier = 0.006f;
        m_Line.sharedMaterial = RaumTest.NeuesMaterial(Farbe(0.9f), false);
        m_Line.positionCount = 0;
    }

    void OnEnable() { m_Plane.boundaryChanged += OnBoundary; }
    void OnDisable() { m_Plane.boundaryChanged -= OnBoundary; }
    void Start() { OnBoundary(default); }

    Color Farbe(float a)
    {
        switch (m_Plane.alignment)
        {
            case PlaneAlignment.HorizontalUp: return new Color(0.2f, 0.9f, 0.3f, a);
            case PlaneAlignment.Vertical: return new Color(0.2f, 0.5f, 1f, a);
            default: return new Color(0.7f, 0.7f, 0.7f, a);
        }
    }

    void OnBoundary(ARPlaneBoundaryChangedEventArgs args)
    {
        var b = m_Plane.boundary;
        m_Verts.Clear();
        m_Tris.Clear();
        if (b.Length < 3) { m_Mesh.Clear(); m_Line.positionCount = 0; return; }

        Vector3 mitte = Vector3.zero;
        for (int i = 0; i < b.Length; i++) mitte += new Vector3(b[i].x, 0, b[i].y);
        mitte /= b.Length;
        m_Verts.Add(mitte);
        for (int i = 0; i < b.Length; i++) m_Verts.Add(new Vector3(b[i].x, 0, b[i].y));
        for (int i = 0; i < b.Length; i++)
        {
            m_Tris.Add(0);
            m_Tris.Add(1 + i);
            m_Tris.Add(1 + (i + 1) % b.Length);
        }
        m_Mesh.Clear();
        m_Mesh.SetVertices(m_Verts);
        m_Mesh.SetTriangles(m_Tris, 0);
        m_Mesh.RecalculateBounds();

        m_Line.positionCount = b.Length;
        for (int i = 0; i < b.Length; i++) m_Line.SetPosition(i, new Vector3(b[i].x, 0.002f, b[i].y));

        // Ausrichtung kann sich anfangs noch ändern -> Farbe nachziehen
        m_Renderer.sharedMaterial.color = Farbe(0.28f);
        m_Line.sharedMaterial.color = Farbe(0.9f);
    }

    void Update()
    {
        bool an = Sichtbar && m_Plane.subsumedBy == null && m_Plane.trackingState == TrackingState.Tracking;
        if (m_Renderer.enabled != an) { m_Renderer.enabled = an; m_Line.enabled = an; }
    }
}
