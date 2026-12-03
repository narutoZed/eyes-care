#import "WYLakePlayer.h"
#import <AVFoundation/AVFoundation.h>
#import <QuartzCore/QuartzCore.h>

@implementation WYLakePlayer {
    AVQueuePlayer *_queue;
    AVPlayerLooper *_loop;
    AVPlayerLayer *_film;
    CALayer *_poster;
}
- (instancetype)initWithFrame:(NSRect)frame directory:(NSURL *)directory {
    if ((self=[super initWithFrame:frame])) {
        self.wantsLayer=YES;
        self.autoresizingMask=NSViewWidthSizable|NSViewHeightSizable;
        _poster=[CALayer layer];
        NSImage *image=[[NSImage alloc] initWithContentsOfURL:[directory URLByAppendingPathComponent:@"lake.jpg"]];
        _poster.contents=(__bridge id)[image CGImageForProposedRect:NULL context:nil hints:nil];
        _poster.contentsGravity=kCAGravityResizeAspectFill;
        [self.layer addSublayer:_poster];
        _queue=[AVQueuePlayer new];
        _queue.muted=YES;
        _queue.preventsDisplaySleepDuringVideoPlayback=NO;
        AVPlayerItem *item=[AVPlayerItem playerItemWithURL:[directory URLByAppendingPathComponent:@"lake.mp4"]];
        _loop=[AVPlayerLooper playerLooperWithPlayer:_queue templateItem:item];
        _film=[AVPlayerLayer playerLayerWithPlayer:_queue];
        _film.videoGravity=AVLayerVideoGravityResizeAspectFill;
        _film.opacity=0;
        [self.layer addSublayer:_film];
        [_film addObserver:self forKeyPath:@"readyForDisplay" options:NSKeyValueObservingOptionInitial|NSKeyValueObservingOptionNew context:&_film];
        [self layout];
    }
    return self;
}
- (void)observeValueForKeyPath:(NSString *)key ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
    if(context!=&_film){[super observeValueForKeyPath:key ofObject:object change:change context:context];return;}
    dispatch_async(dispatch_get_main_queue(), ^{
        [CATransaction begin];[CATransaction setDisableActions:YES];
        self->_film.opacity=self->_film.readyForDisplay?1:0;
        [CATransaction commit];
    });
}
- (void)layout {
    [super layout];
    [CATransaction begin];[CATransaction setDisableActions:YES];
    _poster.frame=self.bounds;_film.frame=self.bounds;
    [CATransaction commit];
}
- (NSTimeInterval)sceneTime {
    double seconds=CMTimeGetSeconds(_queue.currentTime);
    // Native loop begins at source frame 36 (30 fps). Its final 1.2 seconds
    // dissolve onto the first 36 source frames before wrapping.
    if(!_film.readyForDisplay || !isfinite(seconds))return -1;
    return seconds>=17.4?seconds-16.8:seconds+1.2;
}
- (void)play { [_queue play]; }
- (void)pause { [_queue pause]; }
- (void)dealloc {
    [_film removeObserver:self forKeyPath:@"readyForDisplay" context:&_film];
    [_queue pause];[_loop disableLooping];_film.player=nil;[_queue removeAllItems];
}
@end
