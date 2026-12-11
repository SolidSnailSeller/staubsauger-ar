using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.XR.ARSubsystems;
using UnityEngine;
using UnityEngine.XR.ARSubsystems;

/// <summary>
/// Legt die ARCore-Bildbibliothek mit dem Raum-Marker als Asset an
/// (Assets/Resources/RaumMarkerBibliothek.asset). Beim Bauen wandelt das ARCore-Paket sie
/// mit "arcoreimg" in eine ARCore-Datenbank um und meldet in der Konsole, falls das Bild
/// zu wenig Merkmale hat (Bewertung unter 75).
/// Läuft automatisch beim Öffnen des Projekts und vor jedem Build.
/// </summary>
[InitializeOnLoad]
public class MarkerBibliothek : IPreprocessBuildWithReport
{
    public const string BibliothekPfad = "Assets/Resources/RaumMarkerBibliothek.asset";
    const string BildPfad = "Assets/Marker/raummarker.png";
    const string Name = "raummarker";
    const float BreiteM = 0.18f;

    static MarkerBibliothek()
    {
        EditorApplication.delayCall += () => Sicherstellen();
    }

    // vor dem ARCore-Bildprozessor (der hat callbackOrder 2)
    public int callbackOrder => 0;
    public void OnPreprocessBuild(BuildReport report) => Sicherstellen();

    [MenuItem("Saug-AR/Marker-Bibliothek neu anlegen")]
    static void NeuAnlegen()
    {
        AssetDatabase.DeleteAsset(BibliothekPfad);
        Sicherstellen();
    }

    public static bool Sicherstellen()
    {
        var vorhanden = AssetDatabase.LoadAssetAtPath<XRReferenceImageLibrary>(BibliothekPfad);
        if (vorhanden != null && vorhanden.count > 0 && vorhanden[0].texture != null)
            return true;

        var tex = AssetDatabase.LoadAssetAtPath<Texture2D>(BildPfad);
        if (tex == null)
        {
            Debug.LogError("Saug-AR: Marker-Bild fehlt: " + BildPfad);
            return false;
        }

        if (vorhanden != null) AssetDatabase.DeleteAsset(BibliothekPfad);
        if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");

        var lib = ScriptableObject.CreateInstance<XRReferenceImageLibrary>();
        AssetDatabase.CreateAsset(lib, BibliothekPfad);
        lib.Add();
        lib.SetTexture(0, tex, true);
        lib.SetName(0, Name);
        lib.SetSpecifySize(0, true);
        lib.SetSize(0, new Vector2(BreiteM, BreiteM));
        EditorUtility.SetDirty(lib);
        AssetDatabase.SaveAssets();
        AssetDatabase.Refresh();
        Debug.Log("Saug-AR: Marker-Bibliothek angelegt: " + BibliothekPfad);
        return true;
    }
}
