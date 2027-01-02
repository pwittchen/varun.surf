package com.github.pwittchen.varun.model.article;

import java.util.List;

/**
 * One piece of an article. The type says which of the other fields it uses; docs/ARTICLES.md
 * describes them all. Texts take **bold**, *emphasis* and [links](/spot/jastarnia).
 *
 * @param text      the copy of a paragraph, heading, tip or spot, the title of a video
 * @param items     rows of a list
 * @param ordered   whether the list is numbered
 * @param image     path under {@code /images}
 * @param images    pictures of a gallery
 * @param spot      slug of the spot a spot card or a 3D view shows
 * @param spots     slugs a widget shows, every spot with a card when left out
 * @param video     YouTube video id
 * @param questions the questions of an FAQ
 */
public record ArticleBlock(
        String type,
        String text,
        List<String> items,
        boolean ordered,
        String image,
        String alt,
        String caption,
        List<Picture> images,
        String spot,
        List<String> spots,
        String video,
        List<Question> questions
) {
    public static final String TEXT = "text";
    public static final String HEADING = "heading";
    public static final String LIST = "list";
    public static final String TIP = "tip";
    public static final String IMAGE = "image";
    public static final String GALLERY = "gallery";
    public static final String VIDEO = "video";
    public static final String SPOT = "spot";
    public static final String SPOT_3D = "spot-3d";
    public static final String SPOTS_MAP = "spots-map";
    public static final String SPOTS_WIND = "spots-wind";
    public static final String SPOTS_TABLE = "spots-table";
    public static final String CALCULATOR = "calculator";
    public static final String SEASON_MAP = "season-map";
    public static final String SEASON_TABLE = "season-table";
    public static final String FAQ = "faq";

    public record Picture(String image, String alt, String caption) {
    }

    public record Question(String question, String answer) {
    }
}
