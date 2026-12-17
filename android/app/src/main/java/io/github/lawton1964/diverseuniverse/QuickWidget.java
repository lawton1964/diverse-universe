package io.github.lawton1964.diverseuniverse;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * Home screen widget with three quick buttons: Add a task, Brain dump and Start focus.
 * Each button opens the app at a link the web app already understands (?do=add, ?do=dump, ?do=focus).
 */
public class QuickWidget extends AppWidgetProvider {
    private static final String APP = "https://lawton1964.github.io/diverse-universe/";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick);
            views.setOnClickPendingIntent(R.id.widget_add, open(context, "?do=add&source=widget", 1));
            views.setOnClickPendingIntent(R.id.widget_dump, open(context, "?do=dump&source=widget", 2));
            views.setOnClickPendingIntent(R.id.widget_focus, open(context, "?do=focus&source=widget", 3));
            views.setOnClickPendingIntent(R.id.widget_head, open(context, "?source=widget", 4));
            manager.updateAppWidget(id, views);
        }
    }

    private static PendingIntent open(Context context, String query, int requestCode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(APP + query), context, LauncherActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
