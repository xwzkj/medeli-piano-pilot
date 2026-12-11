package com.wanzii.medelipiano;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import java.util.ArrayList;
import java.util.List;

/** Clears the launcher overrides saved by builds that switched icons at runtime. */
final class LauncherMigration {
    // MainActivity is enabled by default. Keep it first so that on older Android versions it
    // is restored before the previously enabled alias is reset.
    private static final String[] ALIASES = {
            "MainActivity", "LauncherSystem", "LauncherRed", "LauncherOrange", "LauncherYellow",
            "LauncherGreen", "LauncherTeal", "LauncherBlue", "LauncherPurple", "LauncherPink",
            "LauncherNeutral"
    };

    static void restoreDefaults(Context context) {
        PackageManager manager = context.getPackageManager();
        int flags = PackageManager.DONT_KILL_APP;
        int defaultState = PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
        List<ComponentName> overridden = new ArrayList<>();
        try {
            for (String alias : ALIASES) {
                ComponentName component = new ComponentName(context, context.getPackageName() + "." + alias);
                if (manager.getComponentEnabledSetting(component) != defaultState) {
                    overridden.add(component);
                }
            }
            if (overridden.isEmpty()) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                List<PackageManager.ComponentEnabledSetting> changes = new ArrayList<>();
                for (ComponentName component : overridden) {
                    changes.add(new PackageManager.ComponentEnabledSetting(component, defaultState, flags));
                }
                manager.setComponentEnabledSettings(changes);
            } else {
                for (ComponentName component : overridden) {
                    manager.setComponentEnabledSetting(component, defaultState, flags);
                }
            }
        } catch (RuntimeException error) {
            Log.w("PianoPilot", "Unable to clear old launcher overrides", error);
        }
    }

    private LauncherMigration() { }
}
