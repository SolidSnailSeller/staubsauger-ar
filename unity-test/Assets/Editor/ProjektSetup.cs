using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.XR.Management;
using UnityEditor.XR.Management.Metadata;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.XR.Management;

/// <summary>
/// Menü "Saug-AR" im Unity-Editor:
///  1. Projekt für Android + ARCore einrichten (setzt alle nötigen Einstellungen, falls sie fehlen)
///  2. APK bauen
/// CloudBuild() wird von GitHub Actions (GameCI) aufgerufen.
/// </summary>
public static class ProjektSetup
{
    const string Szene = "Assets/Scenes/RaumTest.unity";
    const string AppId = "de.solidsnailseller.saugarraumtest";

    [MenuItem("Saug-AR/1. Projekt für Android + ARCore einrichten")]
    public static void Einrichten()
    {
        if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.Android)
            EditorUserBuildSettings.SwitchActiveBuildTarget(BuildTargetGroup.Android, BuildTarget.Android);

        var android = NamedBuildTarget.Android;
        PlayerSettings.SetApplicationIdentifier(android, AppId);
        PlayerSettings.SetScriptingBackend(android, ScriptingImplementation.IL2CPP);
        PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
        if ((int)PlayerSettings.Android.minSdkVersion < 29)
            PlayerSettings.Android.minSdkVersion = (AndroidSdkVersions)29;
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
        PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.OpenGLES3 });
        PlayerSettings.defaultInterfaceOrientation = UIOrientation.Portrait;

        ArCoreLoaderEinschalten();
        MarkerBibliothek.Sicherstellen();

        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(Szene, true) };
        AssetDatabase.SaveAssets();
        Debug.Log("Saug-AR: Projekt ist für Android + ARCore eingerichtet.");
    }

    static void ArCoreLoaderEinschalten()
    {
        EditorBuildSettings.TryGetConfigObject(XRGeneralSettings.k_SettingsKey, out XRGeneralSettingsPerBuildTarget proZiel);
        if (proZiel == null)
        {
            if (!AssetDatabase.IsValidFolder("Assets/XR")) AssetDatabase.CreateFolder("Assets", "XR");
            proZiel = ScriptableObject.CreateInstance<XRGeneralSettingsPerBuildTarget>();
            AssetDatabase.CreateAsset(proZiel, "Assets/XR/XRGeneralSettings.asset");
            EditorBuildSettings.AddConfigObject(XRGeneralSettings.k_SettingsKey, proZiel, true);
        }

        var settings = proZiel.SettingsForBuildTarget(BuildTargetGroup.Android);
        if (settings == null)
        {
            settings = ScriptableObject.CreateInstance<XRGeneralSettings>();
            settings.name = "Android Settings";
            proZiel.SetSettingsForBuildTarget(BuildTargetGroup.Android, settings);
            AssetDatabase.AddObjectToAsset(settings, proZiel);
        }
        if (settings.Manager == null)
        {
            var mgr = ScriptableObject.CreateInstance<XRManagerSettings>();
            mgr.name = "Android Providers";
            settings.Manager = mgr;
            AssetDatabase.AddObjectToAsset(mgr, proZiel);
        }
        XRPackageMetadataStore.AssignLoader(settings.Manager, "UnityEngine.XR.ARCore.ARCoreLoader", BuildTargetGroup.Android);
        EditorUtility.SetDirty(proZiel);
        EditorUtility.SetDirty(settings);
    }

    [MenuItem("Saug-AR/2. APK bauen (Ordner build)")]
    public static void ApkBauenMenue()
    {
        var ok = Bauen("build/SaugArRaumtest.apk");
        if (ok) EditorUtility.RevealInFinder("build/SaugArRaumtest.apk");
    }

    /// <summary>Einstieg für GitHub Actions (GameCI unity-builder, buildMethod: ProjektSetup.CloudBuild).</summary>
    public static void CloudBuild()
    {
        string pfad = Argument("-customBuildPath");
        if (string.IsNullOrEmpty(pfad)) pfad = "build/Android/SaugArRaumtest.apk";
        if (Directory.Exists(pfad) || !pfad.EndsWith(".apk", StringComparison.OrdinalIgnoreCase))
            pfad = Path.Combine(pfad, "SaugArRaumtest.apk");
        bool ok = Bauen(pfad);
        EditorApplication.Exit(ok ? 0 : 1);
    }

    static bool Bauen(string pfad)
    {
        Einrichten();
        EditorUserBuildSettings.buildAppBundle = false;
        var ordner = Path.GetDirectoryName(pfad);
        if (!string.IsNullOrEmpty(ordner)) Directory.CreateDirectory(ordner);

        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
        {
            scenes = new[] { Szene },
            locationPathName = pfad,
            target = BuildTarget.Android,
            targetGroup = BuildTargetGroup.Android,
            options = BuildOptions.None,
        });
        Debug.Log("Saug-AR Build: " + report.summary.result + " -> " + pfad +
                  " (" + report.summary.totalErrors + " Fehler)");
        return report.summary.result == BuildResult.Succeeded;
    }

    static string Argument(string name)
    {
        var args = Environment.GetCommandLineArgs();
        for (int i = 0; i < args.Length - 1; i++)
            if (args[i] == name) return args[i + 1];
        return null;
    }
}
