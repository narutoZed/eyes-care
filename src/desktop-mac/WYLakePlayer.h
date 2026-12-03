#import <AppKit/AppKit.h>
NS_ASSUME_NONNULL_BEGIN
@interface WYLakePlayer : NSView
- (instancetype)initWithFrame:(NSRect)frame directory:(NSURL *)directory;
- (void)play;
- (void)pause;
// Time in the source simulation, or -1 before the movie has presented an image.
@property(nonatomic,readonly) NSTimeInterval sceneTime;
@end
NS_ASSUME_NONNULL_END
