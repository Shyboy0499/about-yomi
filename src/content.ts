// The ten real photos of Yomi, in the order the site shows them.
// Files live in public/photos (full size) and public/photos/sm (for WebGL).

export interface Photo {
    file: string;
    title: string;
    note: string;
}

export const photos: Photo[] = [
    { file: 'yomi-01.jpg', title: 'The rug is mine', note: 'My spot: the green rug, the mustard cushion, the black lamp. The 3D room is rebuilt from this photo.' },
    { file: 'yomi-02.jpg', title: 'Is that a treat?', note: 'Eyes up, whiskers forward, fully alert.' },
    { file: 'yomi-03.jpg', title: 'Blep', note: 'A tongue, briefly.' },
    { file: 'yomi-04.jpg', title: 'Under-desk surveillance', note: 'Watching you from the safest spot in the flat.' },
    { file: 'yomi-05.jpg', title: 'Head scratches: accepted', note: 'The slow, happy squint.' },
    { file: 'yomi-06.jpg', title: 'Best side', note: 'Sitting very straight, for the portrait.' },
    { file: 'yomi-07.jpg', title: 'Suspicious of the coconut', note: 'What is it. Why is it here.' },
    { file: 'yomi-08.jpg', title: 'Brave at the vet', note: 'Mostly brave. Very big eyes.' },
    { file: 'yomi-09.jpg', title: 'Check-up day', note: 'Standing tall on the table.' },
    { file: 'yomi-10.jpg', title: 'Mid-groom', note: 'No photos, please.' },
];

/** Seconds into public/video/yomi-tv.mp4 where each photo's segment starts. */
export const TV_SEGMENT = 3;

/**
 * Background music. `null` plays the lo-fi loop generated in src/audio/music.ts.
 * To use your own track, put it in public/audio/ and set this to, for example,
 * 'audio/yomi.mp3'.
 */
export const MUSIC: string | null = null;
