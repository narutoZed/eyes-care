#import <ScreenSaver/ScreenSaver.h>
#import "WYLakePlayer.h"

@interface WYLakeSaver : ScreenSaverView
@end
@implementation WYLakeSaver {
    WYLakePlayer *_landscape;
}
- (instancetype)initWithFrame:(NSRect)frame isPreview:(BOOL)preview {
    if ((self=[super initWithFrame:frame isPreview:preview])) {
        self.animationTimeInterval=1; // AVPlayer provides its own presentation clock.
        NSURL *resources=[NSBundle bundleForClass:WYLakeSaver.class].resourceURL;
        _landscape=[[WYLakePlayer alloc] initWithFrame:self.bounds directory:resources];
        [self addSubview:_landscape];
    }
    return self;
}
- (void)startAnimation { [super startAnimation];[_landscape play]; }
- (void)stopAnimation { [_landscape pause];[super stopAnimation]; }
- (void)animateOneFrame {}
@end
