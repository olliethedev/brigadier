Pod::Spec.new do |s|
  s.name             = 'BrigadierA2UI'
  s.version          = '1.0.0'
  s.summary          = 'Inline A2UI widgets in the session thread'
  s.author           = 'Syncra SRL'
  s.homepage         = 'https://brigadier.sh'
  s.license          = 'UNLICENSED'
  s.platforms        = { :ios => '16.4' }
  s.source           = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files     = '*.swift'
  s.resource_bundles = { 'BrigadierA2UI' => ['dist/embed.html'] }
end
