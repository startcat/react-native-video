#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE (RNVAirplayRoutePicker, NSObject)

RCT_EXTERN_METHOD(show : (NSDictionary*)options resolver : (RCTPromiseResolveBlock)
                      resolve rejecter : (RCTPromiseRejectBlock)reject)

@end
